// logger.js — log ของ API: 1 เหตุการณ์ = 1 บรรทัด มีเวลาเครื่อง (ไทย) และระดับความสำคัญทุกบรรทัด
//
//   2026-12-14 13:04:09.538 [WARN] Access ใช้ไม่ได้: ODBC [HY000 -3810] The database has been placed in a state ...
//
// - เขียนทั้งหน้าจอ (→ logs/server.log เมื่อเปิดด้วย start-server) และไฟล์รายวัน logs/plancost-YYYY-MM-DD.log
//   ไฟล์เก่ากว่า LOG_KEEP_DAYS วัน (ค่าเริ่มต้น 30) ลบเอง
// - install() ทำให้ console.log/warn/error เดิมทั้งโปรแกรมใช้รูปแบบนี้ด้วย (ไม่ต้องแก้ทุกจุด)
// - เปิดในหน้าต่าง cmd: WARN สีเหลือง ERROR สีแดง (ไฟล์ log ไม่มีสี) · ปิดสีด้วย NO_COLOR=1
// - เก็บ WARN/ERROR ล่าสุด 100 รายการไว้ในหน่วยความจำ (ใช้ในบรรทัดสรุปสถานะ)
const fs = require('node:fs');
const path = require('node:path');
const util = require('node:util');

const dir = () => process.env.LOG_DIR || path.join(__dirname, 'logs');
const keepDays = () => Number(process.env.LOG_KEEP_DAYS) || 30;
const RECENT_MAX = 100;
const recent = [];

const p = (n, w = 2) => String(n).padStart(w, '0');
function stamp(d = new Date()) {
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

// error จาก ODBC (array ของ { state, code, message }) → ข้อความสั้นบรรทัดเดียว
function odbcText(list) {
  return 'ODBC ' + list.map((e) => `[${e.state} ${e.code}] ${String(e.message || '').replace(/^(\[[^\]]*\])+\s*/, '')}`).join(' | ');
}
const isOdbcList = (v) => Array.isArray(v) && v.length > 0 && v.every((e) => e && typeof e === 'object' && 'state' in e && 'code' in e);
function brief(v) {
  if (v && Array.isArray(v.odbcErrors) && v.odbcErrors.length) return odbcText(v.odbcErrors);
  if (isOdbcList(v)) return odbcText(v);
  if (v instanceof Error) {
    const frames = String(v.stack || '').split('\n').slice(1, 4).map((s) => s.trim()).join(' ');
    return `${v.name}: ${v.message}${frames ? ` (${frames})` : ''}`;
  }
  return v;
}
function format(args) {
  const a = [...args];
  if (typeof a[0] === 'string' && ISO.test(a[0])) a.shift(); // โค้ดเดิมใส่เวลา ISO เองเป็นตัวแรก — ไม่ต้องซ้ำ
  return util.formatWithOptions({ breakLength: Infinity, compact: true, depth: 4, colors: false }, ...a.map(brief))
    .replace(/\s*\r?\n\s*/g, ' ⏎ ');
}

// ---------- ไฟล์รายวัน ----------
let stream = null;
let streamDay = '';
function cleanup() {
  try {
    const cut = Date.now() - keepDays() * 86400000;
    for (const f of fs.readdirSync(dir())) {
      if (!/^plancost-\d{4}-\d{2}-\d{2}\.log$/.test(f)) continue;
      const full = path.join(dir(), f);
      if (fs.statSync(full).mtimeMs < cut) fs.unlinkSync(full);
    }
  } catch { /* ลบไม่ได้ก็ไม่เป็นไร */ }
}
function fileStream() {
  if (process.env.LOG_FILE === '0') return null;
  const day = stamp().slice(0, 10);
  if (day !== streamDay) {
    try { if (stream) stream.end(); } catch { /* ปิดไปแล้ว */ }
    stream = null; streamDay = day;
    try {
      fs.mkdirSync(dir(), { recursive: true });
      stream = fs.createWriteStream(path.join(dir(), `plancost-${day}.log`), { flags: 'a' });
      stream.on('error', () => { stream = null; });
      cleanup();
    } catch { stream = null; }
  }
  return stream;
}

const orig = { log: console.log.bind(console), warn: console.warn.bind(console), error: console.error.bind(console) };
function write(level, args) {
  const msg = format(args);
  const line = `${stamp()} [${level}] ${msg}`;
  const tty = level === 'INFO' ? process.stdout.isTTY : process.stderr.isTTY;
  const color = tty && !process.env.NO_COLOR ? (level === 'ERROR' ? '\x1b[31m' : level === 'WARN' ? '\x1b[33m' : '') : '';
  (level === 'ERROR' ? orig.error : level === 'WARN' ? orig.warn : orig.log)(color ? `${color}${line}\x1b[0m` : line);
  const s = fileStream();
  if (s) s.write(line + '\n');
  if (level !== 'INFO') {
    recent.push({ time: new Date().toISOString(), level, msg: msg.slice(0, 600) });
    if (recent.length > RECENT_MAX) recent.shift();
  }
  return line;
}

const log = {
  info: (...a) => write('INFO', a),
  warn: (...a) => write('WARN', a),
  error: (...a) => write('ERROR', a),
};

let installed = false;
function install() {
  if (installed) return;
  installed = true;
  console.log = log.info; console.info = log.info;
  console.warn = log.warn;
  console.error = log.error;
}

// ระยะเวลาแบบอ่านง่าย: 45 วินาที / 3 นาที 5 วินาที / 2 ชั่วโมง 10 นาที / 3 วัน 4 ชั่วโมง
function duration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} วินาที`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} นาที${s % 60 ? ` ${s % 60} วินาที` : ''}`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} ชั่วโมง${m % 60 ? ` ${m % 60} นาที` : ''}`;
  return `${Math.floor(h / 24)} วัน${h % 24 ? ` ${h % 24} ชั่วโมง` : ''}`;
}

// ข้อความ WARN/ERROR ล่าสุด (ตัด path ของไฟล์ออก)
const recentProblems = (n = 30) => recent.slice(-n).reverse().map((r) => ({ ...r, msg: r.msg.replace(/[A-Za-z]:\\[^\s'"|]*/g, '<file>') }));

module.exports = { log, install, format, stamp, duration, recentProblems, _test: { recent, odbcText } };
