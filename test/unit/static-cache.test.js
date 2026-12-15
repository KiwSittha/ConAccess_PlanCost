// test/unit/static-cache.test.js — บีบอัด gzip และ cache ของไฟล์หน้าเว็บ (static-cache.js)
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const express = require('express');
const { gzipStatic, staticOptions } = require('../../static-cache');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'plancost-static-'));
const big = 'console.log("PlanCost");\n'.repeat(400); // ~10KB บีบแล้วเล็กลงมาก
fs.mkdirSync(path.join(ROOT, 'app', 'assets'), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'app', 'fonts'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'app', 'assets', 'app-abc123.js'), big);
fs.writeFileSync(path.join(ROOT, 'app', 'index.html'), '<!doctype html><title>x</title>');
fs.writeFileSync(path.join(ROOT, 'app', 'fonts', 'f.woff2'), Buffer.alloc(3000, 1));
fs.writeFileSync(path.join(ROOT, 'plancost.mapping.js'), big);
fs.writeFileSync(path.join(os.tmpdir(), 'plancost-secret.js'), 'SECRET'.repeat(500));

let server; let base;
before(async () => {
  const app = express();
  app.use(gzipStatic(ROOT));
  app.use(express.static(ROOT, staticOptions(ROOT)));
  server = http.createServer(app);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

// ใช้ http ตรงๆ เพราะ fetch คลาย gzip ให้เองและซ่อน header
function get(p, headers = {}) {
  return new Promise((ok, fail) => {
    http.get(base + p, { headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => ok({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', fail);
  });
}
const GZ = { 'Accept-Encoding': 'gzip, deflate, br' };

describe('gzip', () => {
  it('JS ใน /app/assets/ ส่งแบบ gzip เนื้อหาคลายแล้วตรงกับไฟล์ และเล็กลง', async () => {
    const r = await get('/app/assets/app-abc123.js', GZ);
    assert.equal(r.status, 200);
    assert.equal(r.headers['content-encoding'], 'gzip');
    assert.match(r.headers['content-type'], /javascript/);
    assert.equal(zlib.gunzipSync(r.body).toString(), big);
    assert.ok(r.body.length < big.length / 5, `บีบเหลือ ${r.body.length} จาก ${big.length}`);
    assert.equal(r.headers.vary, 'Accept-Encoding');
  });
  it('เบราว์เซอร์ไม่รับ gzip → ส่งไฟล์ธรรมดา', async () => {
    const r = await get('/app/assets/app-abc123.js');
    assert.equal(r.headers['content-encoding'], undefined);
    assert.equal(r.body.toString(), big);
  });
  it('ไฟล์เล็ก (<1KB) และไฟล์ที่บีบไม่ได้ผล (ฟอนต์) ส่งแบบเดิม', async () => {
    assert.equal((await get('/app/index.html', GZ)).headers['content-encoding'], undefined);
    assert.equal((await get('/app/fonts/f.woff2', GZ)).headers['content-encoding'], undefined);
  });
  it('ส่ง ETag เดิมกลับมา → 304 ไม่ส่งเนื้อหาซ้ำ', async () => {
    const a = await get('/plancost.mapping.js', GZ);
    const b = await get('/plancost.mapping.js', { ...GZ, 'If-None-Match': a.headers.etag });
    assert.equal(b.status, 304);
    assert.equal(b.body.length, 0);
  });
  it('แก้ไฟล์แล้ว → บีบใหม่ ได้เนื้อหาใหม่และ ETag ใหม่', async () => {
    const f = path.join(ROOT, 'plancost.mapping.js');
    const a = await get('/plancost.mapping.js', GZ);
    fs.writeFileSync(f, big + '// v2\n');
    const t = new Date(Date.now() + 5000); fs.utimesSync(f, t, t);
    const b = await get('/plancost.mapping.js', GZ);
    assert.notEqual(a.headers.etag, b.headers.etag);
    assert.match(zlib.gunzipSync(b.body).toString(), /\/\/ v2/);
  });
  it('path แบบ ../ ไม่หลุดออกนอกโฟลเดอร์ public', async () => {
    for (const p of ['/../plancost-secret.js', '/%2e%2e/plancost-secret.js', '/app/..%2f..%2fplancost-secret.js']) {
      const r = await get(p, GZ);
      assert.notEqual(r.status, 200, p);
      assert.doesNotMatch(r.body.toString('latin1'), /SECRET/);
    }
  });
});

describe('Cache-Control', () => {
  it('/app/assets/ (ชื่อมี hash) → เก็บได้ 1 ปี แบบ immutable ทั้ง gzip และไม่ gzip', async () => {
    assert.equal((await get('/app/assets/app-abc123.js', GZ)).headers['cache-control'], 'public, max-age=31536000, immutable');
    assert.equal((await get('/app/assets/app-abc123.js')).headers['cache-control'], 'public, max-age=31536000, immutable');
  });
  it('ฟอนต์ → 30 วัน', async () => {
    assert.equal((await get('/app/fonts/f.woff2')).headers['cache-control'], 'public, max-age=2592000');
  });
  it('หน้า HTML และไฟล์ที่ชื่อไม่มี hash → no-cache (อัปเดตแล้วได้ของใหม่ทันที)', async () => {
    assert.equal((await get('/app/')).headers['cache-control'], 'no-cache');
    assert.equal((await get('/app/index.html')).headers['cache-control'], 'no-cache');
    assert.equal((await get('/plancost.mapping.js', GZ)).headers['cache-control'], 'no-cache');
  });
});
