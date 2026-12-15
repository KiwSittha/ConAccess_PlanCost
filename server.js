// server.js — จุดเริ่มต้นของ API
require('dotenv').config();
// log ทุกบรรทัดมีเวลาและระดับ + ไฟล์รายวัน logs/plancost-YYYY-MM-DD.log (ดู logger.js) — ต้องอยู่ก่อนโค้ดอื่น
const { log } = require('./logger');
require('./logger').install();
const monitor = require('./monitor');
const express = require('express');
const db = require('./db');
const { classify } = require('./db-errors');

const auth = require('./auth');

const { PORT = 8000 } = process.env;
let HOST = process.env.HOST || '127.0.0.1';
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1'];
// เปิดให้เครื่องอื่นเข้าถึง (HOST=0.0.0.0) ต้องตั้งรหัสผ่านก่อน ไม่อย่างนั้นใครในเครือข่ายก็แก้ข้อมูลได้
if (!LOCAL_HOSTS.includes(HOST) && !auth.authEnabled()) {
  log.error(`HOST=${HOST} แต่ยังไม่ได้ตั้งรหัสผ่าน (API_PASSWORD ใน .env หรือผู้ใช้ใน server\\users.bat) — เปิดให้เฉพาะเครื่องนี้ (127.0.0.1) ไปก่อน`);
  HOST = '127.0.0.1';
}

const app = express();
app.disable('x-powered-by');

// ---------- header ความปลอดภัยของเบราว์เซอร์ ----------
// CSP: โหลด script/style/ฟอนต์ได้เฉพาะจากเครื่องนี้ (ลดผลถ้ามีช่องโหว่ XSS), frame-ancestors + X-Frame-Options:
// ห้ามเว็บอื่นฝังหน้านี้ใน iframe (clickjacking), blob: = PDF ที่สร้างแล้วเปิดดู/ดาวน์โหลด
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "font-src 'self' data:", "connect-src 'self'",
  "frame-src 'self' blob:", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': CSP,
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
  });
  next();
});
// log คำขอ API ทุกตัว (เวลา, ผล, ผู้ใช้, IP) — ก่อน middleware อื่น จะได้จับเวลาครบ
app.use(monitor.requestLog({ clientIp: auth.clientIp }));
app.use(express.json({ limit: '1mb' }));

// ---------- รหัสผ่าน (ดู auth.js) ----------
auth.routes(app);
app.use(auth.guard);
// บันทึกว่าใครบันทึก/แก้รายการไหน → logs/audit.log
app.use(auth.audit(require('node:path').join(__dirname, 'logs', 'audit.log')));

// ข้อมูลสำหรับบรรทัดสรุปสถานะใน log (แสดงเฉพาะที่เครื่องกลาง ไม่มี API ให้ผู้ใช้ดู)
const engine = require('./excel/engine');
const users = require('./users');
const statusDeps = { db, engine, auth: { userCount: users.count } };

// ---------- รวม route ----------
app.use('/api/t-data', require('./routes/tdata'));
app.use('/api/plancost', require('./routes/plancost'));

// หน้าเว็บ (ฟอร์ม PlanCost ฯลฯ) — เปิดที่ http://localhost:8000/
// บีบอัด gzip + บอกเวลาเก็บ cache ให้เบราว์เซอร์ (ดู static-cache.js)
const { gzipStatic, staticOptions } = require('./static-cache');
const PUBLIC_DIR = require('node:path').join(__dirname, 'public');
app.use(gzipStatic(PUBLIC_DIR));
app.use(express.static(PUBLIC_DIR, staticOptions(PUBLIC_DIR)));
// ถ้ามีตารางอื่น ให้คัดลอก routes/tdata.js เป็นไฟล์ใหม่ แล้วเพิ่มบรรทัดแบบนี้
// app.use('/api/ชื่ออื่น', require('./routes/ชื่อไฟล์'));

// ---------- จัดการ error (Express 5 ส่ง error จาก async มาที่นี่ให้อัตโนมัติ) ----------
app.use((err, req, res, next) => {
  // คำขอผิดรูปแบบที่ express ตรวจเจอก่อนถึง route (JSON เสีย, ข้อมูลใหญ่เกิน ฯลฯ)
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'JSON ไม่ถูกต้อง' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'ข้อมูลใหญ่เกินไป' });
  }
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: 'คำขอไม่ถูกต้อง' });
  }
  // error จาก Access: ไฟล์ถูกล็อก → 503, ผิด Validation Rule → 400, ซ้ำ → 409, อื่นๆ → 500 (ดู db-errors.js)
  const { status, body } = classify(err);
  // 503 (Access ถูกล็อก/หลุด) db.js log ตอนเริ่มและตอนกลับมาแล้ว · error อื่นบอกว่ามาจากคำขอไหน (#id เดียวกับบรรทัดคำขอ)
  if (status >= 500 && status !== 503) log.error(`#${req.id || '-'} ${req.method} ${String(req.originalUrl || '').slice(0, 200)} ผู้ใช้=${req.user ? req.user.name : '-'} →`, err);
  res.status(status).json(body);
});

// ---------- บันทึกสาเหตุถ้า process จะล่ม ----------
process.on('unhandledRejection', (err) => {
  log.error('unhandledRejection:', err);
});
process.on('uncaughtException', (err) => {
  log.error('uncaughtException (API จะปิดตัว แล้ว start-api.js เปิดใหม่):', err);
  process.exit(1);
});
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { log.info(`ปิด API (${sig}) หลังทำงานมา ${require('./logger').duration(process.uptime() * 1000)}`); process.exit(0); });
}

// ---------- เริ่มทำงาน ----------
// เปิด API แม้ตอนเริ่มจะต่อ Access ไม่ได้ (เช่น มีคนเปิดตารางใน Design View อยู่)
// ระหว่างนั้นคำขอจะได้ 503 และพอไฟล์ว่าง API จะต่อฐานข้อมูลได้เองในคำขอถัดไป
(async () => {
  const nUsers = users.count();
  const authDesc = [process.env.API_PASSWORD ? 'รหัสกลาง' : '', nUsers ? `ผู้ใช้รายคน ${nUsers} คน` : ''].filter(Boolean).join(' + ') || 'ไม่ได้ตั้ง';
  let excelDesc = '';
  try { const x = engine.excelStatus(); excelDesc = x.engine === 'none' ? 'ไม่มี (สร้าง PDF ไม่ได้)' : `${x.engine} · เปิดค้าง ${x.mode === 'off' ? 'ปิด' : `อัตโนมัติ (พักเองหลัง ${x.idleMin} นาที)`}`; } catch { excelDesc = '?'; }
  for (const line of monitor.startupLines({ host: HOST, port: PORT, authDesc, excelDesc })) log.info(line);
  try {
    await db.connect();
  } catch (err) {
    log.warn('ยังเชื่อมต่อ Access ไม่ได้ (จะลองใหม่เมื่อมีคำขอเข้ามา)');
  }
  monitor.startStatusTimer(statusDeps);
  app.listen(PORT, HOST, () => {
    log.info(`API พร้อมใช้งานที่ http://localhost:${PORT}`);
    if (!LOCAL_HOSTS.includes(HOST)) {
      // บอกที่อยู่ที่เครื่องอื่นใช้เข้า
      const ips = Object.values(require('node:os').networkInterfaces()).flat()
        .filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => `http://${n.address}:${PORT}/`);
      console.log(`เครื่องอื่นเข้าได้ที่: ${ips.join('  ') || '(ไม่พบ IP ในเครือข่าย)'}  (ต้องใส่รหัสผ่าน)`);
    }
  });
})();
