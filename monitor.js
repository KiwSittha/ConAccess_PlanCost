// monitor.js — log คำขอ API, สรุปสถานะเป็นระยะ และข้อมูลตอนเริ่ม (แสดงเฉพาะที่เครื่องกลาง: หน้าต่าง cmd / logs\)
//
// log คำขอ (1 บรรทัดต่อคำขอ):
//   2026-12-14 13:04:09.538 [INFO] #1k GET /api/t-data/5 → 200 12ms ผู้ใช้=KiwSittha ip=134.236.16.139
//   - 5xx = ERROR (ยกเว้น 501 ไม่มี Excel / 503 Access ล็อก = WARN), ช้ากว่า LOG_SLOW_MS (ค่าเริ่มต้น 3000) หรือ 429 = WARN
//   - คำขอที่หน้าจอถามซ้ำ (คิว PDF, สถานะ Excel, /api/auth, เช็กการเชื่อมต่อทุก 30 วินาที) ไม่ log ถ้าไม่มีปัญหา
//   - ไฟล์หน้าเว็บ (JS/CSS/ฟอนต์) ไม่ log
//   - หมายเลข #… ส่งกลับใน header X-Request-Id ด้วย ใช้จับคู่กับบรรทัด error
// สรุปสถานะทุก LOG_STATUS_MIN นาที (ค่าเริ่มต้น 15, 0 = ปิด)
const os = require('node:os');
const path = require('node:path');
const { log, duration, recentProblems } = require('./logger');

const slowMs = () => Number(process.env.LOG_SLOW_MS) || 3000;
const QUIET = [/^\/api\/plancost\/queue$/, /^\/api\/plancost\/excel$/, /^\/api\/auth$/];
// โปรแกรมถามทุก 30 วินาทีว่ายังต่อ Access ได้ไหม (App.jsx ping) — ไม่ log ถ้าไม่มีปัญหา
const QUIET_URLS = new Set(['/api/t-data?limit=1&recent=1']);
const startedAt = Date.now();
let seq = 0;

// สถิติช่วงล่าสุด (รีเซ็ตทุกครั้งที่สรุปสถานะ) + ทั้งหมดตั้งแต่เปิด
const newPeriod = () => ({ since: Date.now(), count: 0, err4: 0, err5: 0, totalMs: 0, slowest: null, users: new Set() });
let period = newPeriod();
const total = { count: 0, err5: 0 };

function requestLog({ clientIp } = {}) {
  return function requestLogMiddleware(req, res, next) {
    if (!req.path.startsWith('/api/')) return next();
    const t0 = process.hrtime.bigint();
    const apiPath = req.path; // router เปลี่ยน req.path ระหว่างทาง — เก็บไว้ก่อน
    req.id = (++seq).toString(36);
    res.setHeader('X-Request-Id', req.id);
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      const st = res.statusCode;
      const who = req.user ? req.user.name : '-';
      period.count += 1; total.count += 1; period.totalMs += ms;
      if (st >= 500) { period.err5 += 1; total.err5 += 1; } else if (st >= 400 && st !== 401) period.err4 += 1;
      if (req.user) period.users.add(who);
      if (!period.slowest || ms > period.slowest.ms) period.slowest = { ms, what: `${req.method} ${apiPath}` };

      const slow = ms >= slowMs();
      const url0 = String(req.originalUrl || req.url);
      if ((QUIET.some((re) => re.test(apiPath)) || QUIET_URLS.has(url0)) && st < 400 && !slow) return;
      const ip = clientIp ? clientIp(req) : req.socket.remoteAddress;
      const url = String(req.originalUrl || req.url).slice(0, 200);
      const line = `#${req.id} ${req.method} ${url} → ${st} ${Math.round(ms)}ms ผู้ใช้=${who} ip=${ip}`;
      if (st >= 500 && st !== 501 && st !== 503) log.error(line);
      else if (st === 501 || st === 503) log.warn(line); // 501 = เครื่องนี้ไม่มี Excel, 503 = Access ล็อก (ชั่วคราว)
      else if (slow) log.warn(`ช้า ${line}`);
      else if (st === 429) log.warn(line);
      else log.info(line);
    });
    next();
  };
}

const mb = (n) => Math.round(n / 1048576);
function periodSummary(p = period) {
  return {
    minutes: Math.round((Date.now() - p.since) / 60000),
    since: new Date(p.since).toISOString(),
    requests: p.count, errors4xx: p.err4, errors5xx: p.err5,
    avgMs: p.count ? Math.round(p.totalMs / p.count) : 0,
    slowest: p.slowest ? `${p.slowest.what} ${Math.round(p.slowest.ms)}ms` : null,
    users: [...p.users],
  };
}

// ข้อมูลสถานะทั้งหมด (ใช้ทำบรรทัดสรุปสถานะ) — ส่วนที่ต้องใช้ module อื่น ส่งเข้ามาตอนเรียก (กัน require วนกัน)
function snapshot({ db, engine, auth } = {}) {
  const m = process.memoryUsage();
  const dbs = db ? db.status() : null;
  let excel = null;
  try { excel = engine ? engine.excelStatus() : null; } catch { excel = null; }
  return {
    time: new Date().toISOString(),
    server: {
      version: (() => { try { return require('./package.json').version; } catch { return ''; } })(),
      node: process.version, pid: process.pid, host: os.hostname(), platform: `${os.type()} ${os.release()}`,
      startedAt: new Date(startedAt).toISOString(), uptime: duration(Date.now() - startedAt), uptimeMs: Date.now() - startedAt,
      memoryMB: { rss: mb(m.rss), heap: mb(m.heapUsed) }, systemFreeMB: mb(os.freemem()), systemTotalMB: mb(os.totalmem()),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    access: dbs && {
      file: path.basename(String(process.env.DB_PATH || '').replace(/\\/g, '/')), readonly: process.env.DB_READONLY === '1',
      ok: dbs.ok, since: new Date(dbs.since).toISOString(), for: duration(Date.now() - dbs.since),
      lastOk: dbs.lastOk ? new Date(dbs.lastOk).toISOString() : null, errors: dbs.errors, queue: dbs.pending, queries: dbs.queries,
      lastError: dbs.lastError && { time: new Date(dbs.lastError.time).toISOString(), text: dbs.lastError.text.replace(/[A-Za-z]:\\[^\s'"|]*/g, '<file>') },
    },
    excel,
    auth: auth ? { shared: !!process.env.API_PASSWORD, users: auth.userCount ? auth.userCount() : 0 } : null,
    requests: { ...periodSummary(), total: total.count, total5xx: total.err5 },
    problems: recentProblems(30),
  };
}

// บรรทัดสรุปสถานะ (ลง log ทุก LOG_STATUS_MIN นาที)
function statusLine(deps) {
  const s = snapshot(deps);
  const a = s.access;
  const r = s.requests;
  const x = s.excel;
  return [
    `สถานะ: ทำงานมา ${s.server.uptime}`,
    `หน่วยความจำ ${s.server.memoryMB.rss}MB`,
    a ? `Access ${a.ok === false ? `ใช้ไม่ได้ ${a.for}` : a.ok ? 'ปกติ' : 'ยังไม่ได้เชื่อมต่อ'} (คิว ${a.queue})` : null,
    x ? `Excel ${x.engine === 'none' ? 'ไม่มี' : x.state || (x.on ? 'เปิด' : 'พัก')} (คิว PDF ${x.queue || 0})` : null,
    `คำขอ ${r.minutes} นาทีล่าสุด ${r.requests} ครั้ง (4xx ${r.errors4xx}, 5xx ${r.errors5xx}, เฉลี่ย ${r.avgMs}ms${r.slowest ? `, ช้าสุด ${r.slowest}` : ''})`,
    r.users.length ? `ผู้ใช้ ${r.users.join(', ')}` : null,
  ].filter(Boolean).join(' · ');
}

function startStatusTimer(deps) {
  const min = process.env.LOG_STATUS_MIN === undefined ? 15 : Number(process.env.LOG_STATUS_MIN);
  if (!(min > 0)) return null;
  const t = setInterval(() => { log.info(statusLine(deps)); period = newPeriod(); }, min * 60000);
  if (t.unref) t.unref();
  return t;
}

// ข้อมูลตอนเริ่ม: รุ่น, เครื่อง, ฐานข้อมูล, การตั้งค่าที่มีผล
function startupLines({ host, port, authDesc, excelDesc }) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const off = -new Date().getTimezoneOffset();
  const utc = `UTC${off >= 0 ? '+' : '-'}${String(Math.floor(Math.abs(off) / 60)).padStart(2, '0')}:${String(Math.abs(off) % 60).padStart(2, '0')}`;
  let version = '';
  try { version = require('./package.json').version; } catch { /* ไม่มี */ }
  return [
    `===== เริ่ม PlanCost API v${version} · Node ${process.version} · PID ${process.pid} · เครื่อง ${os.hostname()} (${os.type()} ${os.release()}) · เวลาใน log = ${tz} ${utc} =====`,
    `ฐานข้อมูล: ${process.env.DB_PATH || '(ไม่ได้ตั้ง DB_PATH)'}${process.env.DB_READONLY === '1' ? ' (อ่านอย่างเดียว)' : ''} · เปิดที่ http://${host}:${port} · รหัสผ่าน: ${authDesc} · Excel: ${excelDesc}`,
  ];
}

module.exports = { requestLog, snapshot, statusLine, startStatusTimer, startupLines, _test: { periodSummary, reset: () => { period = newPeriod(); } } };
