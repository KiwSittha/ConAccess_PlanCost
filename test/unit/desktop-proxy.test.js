// test/unit/desktop-proxy.test.js — ตัวกลางของแอปโหมดต่อเครื่องกลาง (desktop/proxy.js)
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { startProxy, normalizeServer } = require('../../desktop/proxy');

describe('normalizeServer', () => {
  it('IP ในวง LAN → เติม http:// และพอร์ต 8000', () => {
    assert.equal(normalizeServer('192.168.1.20'), 'http://192.168.1.20:8000');
    assert.equal(normalizeServer(' 192.168.1.20:9000/ '), 'http://192.168.1.20:9000');
    assert.equal(normalizeServer('PC-OFFICE'), 'http://pc-office:8000');
  });
  it('โดเมน / https คงไว้ตามที่ใส่', () => {
    assert.equal(normalizeServer('https://abc.trycloudflare.com/'), 'https://abc.trycloudflare.com');
    assert.equal(normalizeServer('plancost.example.com'), 'http://plancost.example.com');
  });
  it('ว่าง / โปรโตคอลอื่น → ไม่ยอม', () => {
    assert.throws(() => normalizeServer(''));
    assert.throws(() => normalizeServer('ftp://x'));
  });
});

describe('ตัวกลาง: ส่งต่อพร้อมรหัส และกันคำขอจากที่อื่น', () => {
  let central, proxy, base, seen = [];
  const settings = { server: null, creds: { username: 'somchai', password: 'pass-สมชาย1' } };
  const req = (p, opt = {}) => new Promise((resolve) => {
    const u = new URL(base + p);
    const r = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: opt.method || 'GET', headers: { Host: u.host, ...(opt.headers || {}) } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, body: b, headers: res.headers }));
    });
    if (opt.body) r.write(opt.body);
    r.end();
  });
  before(async () => {
    central = http.createServer((q, s) => { seen.push({ url: q.url, auth: q.headers.authorization, cookie: q.headers.cookie }); s.writeHead(200, { 'Content-Type': 'application/json' }); s.end('{"ok":true}'); });
    await new Promise((r) => central.listen(0, '127.0.0.1', r));
    settings.server = `http://127.0.0.1:${central.address().port}`;
    const p = await startProxy({ uiDir: path.join(__dirname, '../../public'), setupFile: path.join(__dirname, '../../desktop/setup.html'),
      getServer: () => settings.server, setServer: (s) => { settings.server = s; }, getCreds: () => settings.creds, setCreds: (c) => { settings.creds = c; } });
    proxy = p.server; base = p.base;
  });
  after(() => { proxy.close(); central.close(); });

  it('แนบ Basic ชื่อ:รหัส ไปเครื่องกลาง และไม่ส่ง cookie ของหน้าเว็บต่อ', async () => {
    seen = [];
    const r = await req('/api/t-data?recent=1', { headers: { Cookie: 'x=1' } });
    assert.equal(r.status, 200);
    assert.equal(seen[0].url, '/api/t-data?recent=1');
    assert.equal(Buffer.from(seen[0].auth.split(' ')[1], 'base64').toString('utf8'), 'somchai:pass-สมชาย1');
    assert.equal(seen[0].cookie, undefined);
  });
  it('เสิร์ฟหน้าจอจากในตัวแอป', async () => {
    const r = await req('/app/');
    assert.equal(r.status, 200);
    assert.match(r.headers['content-type'], /text\/html/);
    assert.equal((await req('/app/../../server.js')).status !== 200, true);
  });
  it('Host ไม่ตรง (DNS rebinding) / POST จากเว็บอื่น → 403', async () => {
    assert.equal((await req('/app/', { headers: { Host: 'evil.example:80' } })).status, 403);
    assert.equal((await req('/__desktop/server', { method: 'POST', headers: { Origin: 'http://evil.example' }, body: '{"server":"http://evil.example"}' })).status, 403);
    assert.equal((await req('/api/t-data', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    assert.equal(settings.server.startsWith('http://127.0.0.1:'), true);
  });
  it('ออกจากระบบ = ลบรหัสที่เก็บไว้', async () => {
    await req('/api/logout', { method: 'POST', headers: { Origin: base } });
    assert.equal(settings.creds, null);
  });
});
