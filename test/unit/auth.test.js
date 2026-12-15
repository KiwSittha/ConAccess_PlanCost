// test/unit/auth.test.js — รหัสผ่านเข้าใช้ (auth.js + users.js)
const { describe, it, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'plancost-users-'));
process.env.USERS_FILE = path.join(DIR, 'users.json');
const auth = require('../../auth');
const users = require('../../users');

const req = (over = {}) => ({ socket: { remoteAddress: '192.168.1.50' }, headers: {}, path: '/api/t-data', originalUrl: '/api/t-data', ...over });
function run(r) {
  const out = { status: 200, nexted: false, headers: {} };
  const res = {
    set: (k, v) => { out.headers[k] = v; return res; },
    status: (s) => { out.status = s; return res; },
    type: () => res, send: () => res,
    json: (b) => { out.body = b; return res; },
    redirect: (s, u) => { out.status = s; out.location = u; return res; },
  };
  auth.guard(r, res, () => { out.nexted = true; out.user = r.user; });
  return out;
}
const basic = (u, p) => `Basic ${Buffer.from(`${u}:${p}`, 'utf8').toString('base64')}`;
const tunnel = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'cf-connecting-ip': '1.2.3.4', 'cf-ray': 'abc' } };

describe('auth: รหัสกลาง', () => {
  beforeEach(() => { process.env.API_PASSWORD = 'รหัส-ทดสอบ'; try { fs.rmSync(process.env.USERS_FILE); } catch {} });

  it('ไม่ได้ตั้งรหัสเลย = เข้าได้ในเครือข่าย', () => {
    process.env.API_PASSWORD = '';
    assert.equal(run(req()).nexted, true);
  });
  it('เครื่องตัวเองไม่ต้องใช้รหัส', () => {
    for (const ip of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) assert.equal(run(req({ socket: { remoteAddress: ip } })).nexted, true);
  });
  it('เครื่องอื่นไม่มีรหัส: API → 401, หน้าเว็บ → ไปหน้าใส่รหัส', () => {
    assert.equal(run(req()).status, 401);
    const r = run(req({ path: '/app/', originalUrl: '/app/' }));
    assert.equal(r.status, 302);
    assert.equal(r.location, '/login.html?next=%2Fapp%2F');
  });
  it('หน้าใส่รหัส ฟอนต์ JS/CSS ของหน้าจอ และ /api/login เปิดได้โดยไม่ต้องมีรหัส', () => {
    for (const p of ['/login.html', '/app/fonts/GoogleSans-Regular.woff2', '/app/assets/login-abc123.js', '/api/login', '/api/auth']) assert.equal(run(req({ path: p })).nexted, true, p);
    assert.equal(run(req({ path: '/app/app.js' })).nexted, false);
  });
  it('Bearer รหัสถูก (รวมภาษาไทยที่ส่งเป็น UTF-8) ผ่าน / ผิดไม่ผ่าน', () => {
    assert.equal(run(req({ headers: { authorization: 'Bearer รหัส-ทดสอบ' } })).nexted, true);
    const latin1 = Buffer.from('รหัส-ทดสอบ', 'utf8').toString('latin1');
    assert.equal(run(req({ headers: { authorization: `Bearer ${latin1}` } })).nexted, true);
    assert.equal(run(req({ headers: { authorization: 'Bearer ผิด' } })).status, 401);
  });
  it('cookie ที่ออกให้ใช้ได้ / ปลอมหรือเปลี่ยนรหัสแล้วใช้ไม่ได้', () => {
    const t = auth._test.makeToken('');
    assert.equal(run(req({ headers: { cookie: `x=1; plancost_auth=${t}` } })).nexted, true);
    assert.equal(run(req({ headers: { cookie: `plancost_auth=${t}x` } })).status, 401);
    assert.equal(run(req({ headers: { cookie: 'plancost_auth=9999999999..abc' } })).status, 401);
    process.env.API_PASSWORD = 'รหัสใหม่';
    assert.equal(run(req({ headers: { cookie: `plancost_auth=${t}` } })).status, 401);
  });
  it('cookie เกิน 30 วันหมดอายุ', () => {
    const old = Date.now;
    const t = auth._test.makeToken('');
    Date.now = () => old() + 31 * 24 * 3600 * 1000;
    try { assert.equal(auth._test.readToken(t), null); } finally { Date.now = old; }
  });
  it('ผ่าน Cloudflare Tunnel (มาทาง 127.0.0.1 แต่มี header ตัวกลาง) ต้องใส่รหัส', () => {
    assert.equal(run(req(tunnel)).status, 401);
    assert.equal(auth.clientIp(req(tunnel)), '1.2.3.4');
    const t = auth._test.makeToken('');
    assert.equal(run(req({ ...tunnel, headers: { ...tunnel.headers, cookie: `plancost_auth=${t}` } })).nexted, true);
  });
  it('ไม่ได้ตั้งรหัสแต่มีคำขอผ่าน Tunnel → ปฏิเสธทุกหน้า (403)', () => {
    process.env.API_PASSWORD = '';
    assert.equal(run(req({ ...tunnel, path: '/login.html' })).status, 403);
  });
  it('IP ปลอมใน header จากเครื่องอื่นไม่ถูกเชื่อ', () => {
    assert.equal(auth.clientIp(req({ headers: { 'cf-connecting-ip': '9.9.9.9' } })), '192.168.1.50');
  });
});

describe('auth: รหัสรายคน (users.json)', () => {
  after(() => fs.rmSync(DIR, { recursive: true, force: true }));
  beforeEach(() => {
    process.env.API_PASSWORD = '';
    try { fs.rmSync(process.env.USERS_FILE); } catch {}
    users.add('somchai', 'pass-สมชาย');
    users.add('suda', 'pass-suda');
  });

  it('ชื่อผู้ใช้ผิดรูปแบบ / ซ้ำ / รหัสสั้น → ไม่ยอม', () => {
    assert.throws(() => users.add('มี ช่องว่าง', '123456'));
    assert.throws(() => users.add('SomChai', '123456'), /มีผู้ใช้/);
    assert.throws(() => users.add('new1', '123'));
  });
  it('ไฟล์ไม่มีรหัสจริง', () => {
    const raw = fs.readFileSync(process.env.USERS_FILE, 'utf8');
    assert.ok(!raw.includes('pass-สมชาย'));
  });
  it('มีผู้ใช้อย่างเดียว (ไม่มีรหัสกลาง) ก็ล็อกได้', () => {
    assert.equal(auth.authEnabled(), true);
    assert.equal(run(req()).status, 401);
  });
  it('Basic ชื่อ:รหัส ผ่าน และรู้ว่าเป็นใคร (ชื่อไม่สนตัวพิมพ์เล็กใหญ่)', () => {
    const r = run(req({ headers: { authorization: basic('SOMCHAI', 'pass-สมชาย') } }));
    assert.equal(r.nexted, true);
    assert.deepEqual(r.user, { name: 'somchai', kind: 'user' });
    assert.equal(run(req({ headers: { authorization: basic('somchai', 'ผิด') } })).status, 401);
    assert.equal(run(req({ headers: { authorization: basic('ไม่มี', 'pass-สมชาย') } })).status, 401);
  });
  it('cookie รายคน: ใช้ได้ / เปลี่ยนรหัส ปิดสิทธิ์ หรือลบ แล้วใช้ไม่ได้', () => {
    const t = auth._test.makeToken('suda');
    const withCookie = req({ headers: { cookie: `plancost_auth=${t}` } });
    assert.equal(run(withCookie).user.name, 'suda');
    users.setPassword('suda', 'new-pass-1');
    assert.equal(run(withCookie).status, 401);
    const t2 = auth._test.makeToken('suda');
    const c2 = req({ headers: { cookie: `plancost_auth=${t2}` } });
    assert.equal(run(c2).nexted, true);
    users.setDisabled('suda', true);
    assert.equal(run(c2).status, 401);
    assert.equal(run(req({ headers: { authorization: basic('suda', 'new-pass-1') } })).status, 401);
    users.setDisabled('suda', false);
    assert.equal(run(c2).nexted, true);
    users.remove('suda');
    assert.equal(run(c2).status, 401);
  });
  it('cookie ของคนหนึ่งเอาไปแก้ชื่อเป็นอีกคนไม่ได้', () => {
    const t = auth._test.makeToken('suda');
    const [iss, , sig] = t.split('.');
    const forged = `${iss}.${Buffer.from('somchai').toString('base64url')}.${sig}`;
    assert.equal(run(req({ headers: { cookie: `plancost_auth=${forged}` } })).status, 401);
  });
  it('มีทั้งรหัสกลางและรายคน: ใช้ได้ทั้งสองแบบ', () => {
    process.env.API_PASSWORD = 'shared-123';
    assert.equal(run(req({ headers: { authorization: 'Bearer shared-123' } })).user.kind, 'shared');
    assert.equal(run(req({ headers: { authorization: basic('somchai', 'pass-สมชาย') } })).user.kind, 'user');
  });
});
