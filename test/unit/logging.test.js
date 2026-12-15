// test/unit/logging.test.js — log (logger.js), log คำขอ/สถานะ (monitor.js) และสถานะ Access (db.js)
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'plancost-log-'));
process.env.LOG_DIR = DIR;
const logger = require('../../logger');
const monitor = require('../../monitor');

// ปิดการพิมพ์ออกหน้าจอระหว่างเทสต์ (ยังเขียนไฟล์)
const quiet = (fn) => { const o = [console.log, console.warn, console.error]; return (...a) => { try { return fn(...a); } finally { [console.log, console.warn, console.error] = o; } }; };

describe('logger: รูปแบบบรรทัด', () => {
  it('ทุกบรรทัดขึ้นต้นด้วยเวลาเครื่องและระดับ', () => {
    const line = logger.log.info('ทดสอบ');
    assert.match(line, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3} \[INFO\] ทดสอบ$/);
  });
  it('โค้ดเดิมที่ส่งเวลา ISO มาเป็นตัวแรก → ไม่แสดงเวลาซ้ำ', () => {
    assert.equal(logger.format(['2026-12-14T06:04:09.538Z', 'PDF ต้นทุน total=1004']), 'PDF ต้นทุน total=1004');
  });
  it('error จาก ODBC (หลายบรรทัดเดิม) → บรรทัดเดียว มีรหัสและข้อความ', () => {
    const odbc = [{ state: 'HY000', code: -3810, message: '[Microsoft][ODBC Microsoft Access Driver] The database has been placed in a state' }];
    const txt = logger.format([odbc]);
    assert.equal(txt, 'ODBC [HY000 -3810] The database has been placed in a state');
    assert.equal(logger.format([Object.assign(new Error('x'), { odbcErrors: odbc })]), txt);
  });
  it('object / Error / ข้อความหลายบรรทัด → ไม่มีขึ้นบรรทัดใหม่', () => {
    for (const v of [{ a: { b: [1, 2, 3] } }, new Error('boom'), 'a\nb\r\nc']) assert.doesNotMatch(logger.format([v]), /\n/);
  });
  it('เขียนลงไฟล์รายวัน plancost-YYYY-MM-DD.log', async () => {
    logger.log.warn('ลงไฟล์');
    await new Promise((r) => setTimeout(r, 50));
    const f = fs.readdirSync(DIR).find((x) => /^plancost-\d{4}-\d{2}-\d{2}\.log$/.test(x));
    assert.ok(f);
    assert.match(fs.readFileSync(path.join(DIR, f), 'utf8'), /\[WARN\] ลงไฟล์/);
  });
  it('WARN/ERROR ล่าสุดเก็บไว้ในหน่วยความจำ และตัด path ของไฟล์ออก', () => {
    logger.log.error('เปิดไฟล์ C:\\data\\secret.accdb ไม่ได้');
    const p = logger.recentProblems(1)[0];
    assert.equal(p.level, 'ERROR');
    assert.doesNotMatch(p.msg, /secret\.accdb/);
  });
  it('install(): console.error เดิมใช้รูปแบบใหม่', quiet(() => {
    const seen = [];
    logger.install();
    const line = (() => { const o = process.stderr.write; process.stderr.write = (s) => { seen.push(String(s)); return true; }; try { console.error('จาก console'); } finally { process.stderr.write = o; } })();
    assert.ok(seen.some((s) => /\[ERROR\] จาก console/.test(s)), seen.join('|'));
    void line;
  }));
  it('duration อ่านง่าย', () => {
    assert.equal(logger.duration(45000), '45 วินาที');
    assert.equal(logger.duration(185000), '3 นาที 5 วินาที');
    assert.equal(logger.duration(2 * 3600000 + 600000), '2 ชั่วโมง 10 นาที');
  });
});

describe('monitor: log คำขอ', () => {
  let server; let base; const lines = [];
  before(async () => {
    const express = require('express');
    const app = express();
    app.use(monitor.requestLog());
    app.use((req, res, next) => { req.user = { name: 'สมชาย' }; next(); });
    app.get('/api/ok', (req, res) => res.json({}));
    app.get('/api/boom', (req, res) => res.status(500).json({}));
    app.get('/api/locked', (req, res) => res.status(503).json({}));
    app.get('/api/plancost/queue', (req, res) => res.json({}));
    app.get('/api/t-data', (req, res) => res.json([]));
    app.get('/api/noexcel', (req, res) => res.status(501).json({}));
    app.get('/app/x.js', (req, res) => res.send('x'));
    server = http.createServer(app);
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    base = `http://127.0.0.1:${server.address().port}`;
    for (const k of ['info', 'warn', 'error']) { const o = logger.log[k]; logger.log[k] = (...a) => { lines.push(`${k} ${logger.format(a)}`); return ''; }; logger.log[`_${k}`] = o; }
  });
  after(() => { for (const k of ['info', 'warn', 'error']) logger.log[k] = logger.log[`_${k}`]; server.close(); });
  const hit = async (p) => { const r = await fetch(base + p); await r.text(); await new Promise((ok) => setTimeout(ok, 20)); return r; };

  it('คำขอปกติ → INFO มีวิธี path ผล เวลา ผู้ใช้ และ X-Request-Id', async () => {
    const r = await hit('/api/ok?x=1');
    const id = r.headers.get('x-request-id');
    assert.ok(id);
    assert.match(lines.at(-1), new RegExp(`^info #${id} GET /api/ok\\?x=1 → 200 \\d+ms ผู้ใช้=สมชาย ip=`));
  });
  it('500 → ERROR, 503 (Access ล็อก) และ 501 (ไม่มี Excel) → WARN', async () => {
    await hit('/api/boom'); assert.match(lines.at(-1), /^error .* → 500/);
    await hit('/api/locked'); assert.match(lines.at(-1), /^warn .* → 503/);
    await hit('/api/noexcel'); assert.match(lines.at(-1), /^warn .* → 501/);
  });
  it('คำขอที่หน้าจอถามซ้ำ (คิว PDF) และไฟล์หน้าเว็บ → ไม่ log', async () => {
    const n = lines.length;
    await hit('/api/plancost/queue'); await hit('/app/x.js'); await hit('/api/t-data?limit=1&recent=1');
    assert.equal(lines.length, n);
    await hit('/api/t-data?limit=200&recent=1');
    assert.equal(lines.length, n + 1, 'หน้ารายการจริงต้อง log');
  });
  it('สรุปสถานะ: นับคำขอ ข้อผิดพลาด และผู้ใช้ — path ของคำขอที่ช้าสุดเป็น path เต็ม', () => {
    const s = monitor.snapshot();
    assert.ok(s.requests.requests >= 4);
    assert.ok(s.requests.errors5xx >= 1);
    assert.deepEqual(s.requests.users, ['สมชาย']);
    assert.match(s.requests.slowest, /^GET \/api\//);
    assert.match(monitor.statusLine(), /^สถานะ: ทำงานมา .* · คำขอ \d+ นาทีล่าสุด \d+ ครั้ง/);
  });
});

describe('db: สถานะ Access ใช้ไม่ได้ → กลับมาใช้ได้', () => {
  it('log ตอนเริ่มใช้ไม่ได้ครั้งเดียว และตอนกลับมาพร้อมระยะเวลาและจำนวนครั้ง', async () => {
    let locked = false;
    const lockErr = () => Object.assign(new Error('x'), { odbcErrors: [{ state: 'HY000', code: -3810, message: 'placed in a state' }] });
    const fake = { connect: async () => ({ query: async () => { if (locked) throw lockErr(); const a = [{ id: 1 }]; a.count = 1; return a; }, close: async () => {} }) };
    require.cache[require.resolve('odbc')] = { id: 'odbc', filename: 'odbc', loaded: true, exports: fake };
    delete require.cache[require.resolve('../../db')];
    const db = require('../../db');
    const seen = [];
    const o = { info: logger.log.info, warn: logger.log.warn };
    logger.log.info = (...a) => { seen.push(`info ${logger.format(a)}`); return ''; };
    logger.log.warn = (...a) => { seen.push(`warn ${logger.format(a)}`); return ''; };
    try {
      await db.query('SELECT 1');
      locked = true;
      for (let i = 0; i < 3; i++) await assert.rejects(db.query('SELECT 1'));
      assert.equal(db.status().ok, false);
      assert.equal(db.status().errors, 3);
      locked = false;
      await db.query('SELECT 1');
    } finally { Object.assign(logger.log, o); delete require.cache[require.resolve('odbc')]; }
    assert.equal(seen.filter((l) => /Access ใช้ไม่ได้/.test(l)).length, 1, seen.join('\n'));
    assert.match(seen.find((l) => /กลับมาใช้ได้/.test(l)), /ใช้ไม่ได้ไป \d+ วินาที \(ผิดพลาด 3 ครั้ง\)/);
    assert.equal(db.status().ok, true);
    assert.equal(db.status().pending, 0);
  });
});
