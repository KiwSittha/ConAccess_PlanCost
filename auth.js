// auth.js — รหัสผ่านเข้าใช้ PlanCost เมื่อเปิดให้เครื่องอื่น/โปรแกรมอื่นเข้าถึง
//
// มี 2 แบบ ใช้คู่กันได้:
//   1) รหัสกลาง   — API_PASSWORD ใน .env (ทุกคนใช้รหัสเดียวกัน)
//   2) รหัสรายคน  — users.json (จัดการด้วย server\users.bat) รู้ว่าใครบันทึกอะไร ยกเลิกสิทธิ์ทีละคนได้
//
// กติกา:
//   - คำขอจากเครื่องตัวเอง (127.0.0.1 / ::1) ไม่ต้องใช้รหัส — แอปบนเครื่องกลางใช้ได้เหมือนเดิม
//     (ยกเว้นคำขอที่ผ่าน Cloudflare Tunnel / proxy ซึ่งเข้ามาทาง 127.0.0.1 แต่มาจากอินเทอร์เน็ตจริง)
//   - เบราว์เซอร์ / แอป: หน้า /login.html ใส่ชื่อผู้ใช้ + รหัส → ได้ cookie (จำไว้ 30 วัน)
//   - โปรแกรมอื่น: header  Authorization: Basic base64(ชื่อ:รหัส)   หรือ   Authorization: Bearer <รหัสกลาง>
//   - ใส่รหัสผิดเกิน 10 ครั้งใน 5 นาที จากที่เดียวกัน → ต้องรอ
//   - เปลี่ยนรหัสกลาง / เปลี่ยนรหัสหรือลบผู้ใช้ = cookie เดิมของคนนั้นใช้ไม่ได้ทันที

const crypto = require('node:crypto');
const users = require('./users');

const COOKIE = 'plancost_auth';
const MAX_AGE_S = 30 * 24 * 3600;
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

// หน้าที่เปิดได้โดยไม่ต้องใส่รหัส (หน้าใส่รหัส และฟอนต์ที่หน้านั้นใช้)
// /app/assets/ = JS/CSS ของหน้าจอ (React) ที่หน้าเข้าสู่ระบบต้องใช้ — เป็นโค้ดชุดเดียวกับในโปรแกรม .exe ไม่มีข้อมูลลับ
const PUBLIC_PATHS_RE = [/^\/login\.html$/, /^\/app\/fonts\//, /^\/app\/assets\//, /^\/favicon\.ico$/, /^\/api\/login$/, /^\/api\/logout$/, /^\/api\/auth$/];

// path ที่มี .. หรือ %2e (จุดที่เข้ารหัส) ไม่นับเป็นหน้าสาธารณะ — กันการใช้ /app/assets/%2e%2e/... เลี่ยงรหัส
const isPublicPath = (p) => !/\.\.|%2e/i.test(p) && PUBLIC_PATHS_RE.some((re) => re.test(p));
// ตัดตัวขึ้นบรรทัดใหม่/อักขระควบคุมก่อนเขียน log (กันการปลอมบรรทัดใน server.log)
const forLog = (s) => String(s).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 60);

const sharedPassword = () => process.env.API_PASSWORD || '';
const authEnabled = () => !!sharedPassword() || users.count() > 0;

// คำขอที่ผ่านตัวกลาง (Cloudflare Tunnel, reverse proxy) เข้ามาทาง 127.0.0.1 แต่จริงๆ มาจากอินเทอร์เน็ต
const PROXY_HEADERS = ['cf-connecting-ip', 'cf-ray', 'x-forwarded-for', 'x-real-ip', 'forwarded'];
const viaProxy = (req) => PROXY_HEADERS.some((h) => req.headers[h] !== undefined);
const isLoopback = (req) => LOOPBACK.has(req.socket.remoteAddress) && !viaProxy(req);
// IP ของผู้ใช้จริง — เชื่อ header ก็ต่อเมื่อมาจากตัวกลางในเครื่องนี้เท่านั้น
function clientIp(req) {
  const ip = req.socket.remoteAddress || '';
  if (LOOPBACK.has(ip) && viaProxy(req)) {
    return String(req.headers['cf-connecting-ip'] || req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || ip).trim();
  }
  return ip;
}

// ---------- cookie ----------
// ลายเซ็นผูกกับ: รหัสกลาง + กุญแจลับใน users.json + (ถ้าเป็นรายคน) ลายนิ้วมือรหัสของคนนั้น
function secret() {
  return crypto.createHash('sha256').update(`plancost:${sharedPassword()}:${users.secret()}`).digest();
}
function sign(payload) { return crypto.createHmac('sha256', secret()).update(payload).digest('base64url'); }
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url');
const unb64 = (s) => Buffer.from(s, 'base64url').toString('utf8');

// who = '' (รหัสกลาง) หรือชื่อผู้ใช้
function makeToken(who = '') {
  const issued = Math.floor(Date.now() / 1000);
  const ver = who ? users.fingerprint(who) : 'shared';
  return `${issued}.${b64(who)}.${sign(`${issued}.${who}.${ver}`)}`;
}
function safeEqual(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
// คืนชื่อผู้ใช้ ('' = รหัสกลาง) หรือ null ถ้าใช้ไม่ได้
function readToken(token) {
  const m = /^(\d+)\.([\w-]*)\.([\w-]+)$/.exec(String(token || ''));
  if (!m) return null;
  const issued = Number(m[1]);
  if (Date.now() / 1000 - issued > MAX_AGE_S) return null;
  let who;
  try { who = unb64(m[2]); } catch { return null; }
  if (who) { if (!users.active(who)) return null; } else if (!sharedPassword()) return null;
  const ver = who ? users.fingerprint(who) : 'shared';
  return safeEqual(m[3], sign(`${issued}.${who}.${ver}`)) ? who : null;
}
function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return ''; } // % เสีย = ไม่มี cookie (ไม่ใช่ 500)
    }
  }
  return '';
}
function sharedOk(given) {
  if (!sharedPassword()) return false;
  const h = (s) => crypto.createHash('sha256').update(String(s)).digest();
  return crypto.timingSafeEqual(h(given), h(sharedPassword()));
}
// Node อ่าน header เป็น latin1 — ข้อความภาษาไทยที่ส่งเป็น UTF-8 ต้องแปลงกลับ
const fromHeader = (s) => [s, Buffer.from(s, 'latin1').toString('utf8')];

// ผู้ใช้ของคำขอนี้: { name, kind: 'local' | 'shared' | 'user' } หรือ null ถ้ายังไม่ผ่าน
function whoIs(req) {
  if (isLoopback(req)) return { name: 'เครื่องกลาง', kind: 'local' };
  if (!authEnabled()) return viaProxy(req) ? null : { name: 'ในเครือข่าย', kind: 'open' };
  const t = readToken(readCookie(req, COOKIE));
  if (t !== null) return t ? { name: t, kind: 'user' } : { name: 'รหัสกลาง', kind: 'shared' };
  const h = String(req.headers.authorization || '');
  if (!h) return null;
  // รหัสที่ส่งมากับ header ก็นับครั้งที่ผิดเหมือนหน้า login — ไม่อย่างนั้นเดารหัสผ่าน header ได้ไม่จำกัด
  // และถูกล็อกแล้วไม่ตรวจรหัสเลย (scrypt ใช้ CPU ~50ms ต่อครั้ง ยิงรัวๆ ทำให้ทั้ง API ช้า)
  const ip = clientIp(req);
  if (tooMany(ip)) { req.authLocked = true; return null; }
  let m = /^Bearer\s+(.+)$/i.exec(h);
  if (m && fromHeader(m[1]).some(sharedOk)) return { name: 'รหัสกลาง', kind: 'shared' };
  m = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(h);
  if (m) {
    const raw = Buffer.from(m[1], 'base64').toString('utf8');
    const i = raw.indexOf(':');
    if (i > 0) {
      const name = raw.slice(0, i); const pass = raw.slice(i + 1);
      if (users.verify(name, pass)) return { name: users.canonical(name), kind: 'user' };
      if (sharedOk(pass) && /^(shared|รหัสกลาง)$/i.test(name)) return { name: 'รหัสกลาง', kind: 'shared' };
    }
  }
  noteFail(ip);
  return null;
}
const authorized = (req) => whoIs(req) !== null;

// ---------- กันเดารหัส ----------
const attempts = new Map(); // ip → [เวลา...]
const WINDOW_MS = 5 * 60000;
const MAX_TRIES = 10;
function tooMany(ip) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  attempts.set(ip, list);
  return list.length >= MAX_TRIES;
}
function noteFail(ip) { (attempts.get(ip) || attempts.set(ip, []).get(ip)).push(Date.now()); }

// ---------- middleware ----------
function guard(req, res, next) {
  if (!authEnabled() && viaProxy(req)) {
    // เปิด Tunnel ไว้แต่ยังไม่ได้ตั้งรหัส → ไม่ให้ใครเข้าเลย
    return res.status(403).type('text/plain; charset=utf-8').send('PlanCost: ยังไม่ได้ตั้งรหัสผ่าน (API_PASSWORD ใน .env หรือผู้ใช้ใน server\\users.bat) จึงยังไม่เปิดให้เข้าจากภายนอก');
  }
  const who = whoIs(req);
  if (who) { req.user = who; return next(); }
  if (isPublicPath(req.path)) return next();
  if (req.authLocked) {
    res.set('Retry-After', String(Math.ceil(WINDOW_MS / 1000)));
    return res.status(429).json({ error: 'ใส่รหัสผิดหลายครั้งเกินไป รอ 5 นาทีแล้วลองใหม่' });
  }
  if (req.path.startsWith('/api/')) {
    res.set('WWW-Authenticate', 'Bearer realm="PlanCost"');
    return res.status(401).json({ error: 'ต้องใส่รหัสผ่านก่อน', login: '/login.html' });
  }
  return res.redirect(302, `/login.html?next=${encodeURIComponent(req.originalUrl || '/')}`);
}

function routes(app) {
  app.get('/api/auth', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const who = whoIs(req);
    res.json({
      required: !isLoopback(req) && (authEnabled() || viaProxy(req)),
      ok: !!who,
      user: who ? who.name : null,
      kind: who ? who.kind : null,
      usernames: users.count() > 0,       // มีผู้ใช้รายคน → หน้าใส่รหัสแสดงช่องชื่อผู้ใช้
      shared: !!sharedPassword(),         // มีรหัสกลาง → ชื่อผู้ใช้เว้นว่างได้
      db: who ? require('node:path').basename(process.env.DB_PATH || '') : undefined, // ชื่อไฟล์ฐานข้อมูล (ให้แอปที่ต่อจากเครื่องอื่นรู้ว่าเป็นฐานจริงหรือทดสอบ)
    });
  });

  app.post('/api/login', (req, res) => {
    const ip = clientIp(req);
    if (!authEnabled()) return res.json({ ok: !viaProxy(req) });
    if (tooMany(ip)) return res.status(429).json({ error: 'ใส่รหัสผิดหลายครั้งเกินไป รอ 5 นาทีแล้วลองใหม่' });
    const body = req.body || {};
    const name = typeof body.username === 'string' ? body.username.trim() : '';
    const given = typeof body.password === 'string' ? body.password : '';
    let who = null;
    if (given && name && users.verify(name, given)) who = users.canonical(name);
    else if (given && !name && sharedOk(given)) who = '';
    if (who === null) {
      noteFail(ip);
      console.warn(new Date().toISOString(), `ใส่รหัสผ่านผิด${name ? ` (ผู้ใช้ ${forLog(name)})` : ''} จาก ${forLog(ip)}`);
      return res.status(401).json({ error: name || !sharedPassword() ? 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' : 'รหัสผ่านไม่ถูกต้อง' });
    }
    attempts.delete(ip);
    // ผ่าน Tunnel = https → ให้ cookie ส่งเฉพาะทาง https
    const secure = req.headers['x-forwarded-proto'] === 'https' || String(req.headers['cf-visitor'] || '').includes('https');
    res.cookie(COOKIE, makeToken(who), { httpOnly: true, sameSite: 'strict', secure, maxAge: MAX_AGE_S * 1000, path: '/' });
    console.log(new Date().toISOString(), `เข้าใช้: ${who || 'รหัสกลาง'} จาก ${ip}`);
    res.json({ ok: true, user: who || 'รหัสกลาง' });
  });

  app.post('/api/logout', (req, res) => {
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });
}

// ---------- บันทึกว่าใครแก้อะไร (logs/audit.log) ----------
function audit(logFile) {
  const fs = require('node:fs');
  const path = require('node:path');
  return (req, res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) || !req.path.startsWith('/api/t-data')) return next();
    res.on('finish', () => {
      const line = [new Date().toISOString(), req.user ? req.user.name : '-', clientIp(req), req.method, req.originalUrl, res.statusCode].join('\t');
      try { fs.mkdirSync(path.dirname(logFile), { recursive: true }); fs.appendFileSync(logFile, line + '\n'); } catch { /* เขียน log ไม่ได้ก็ไม่หยุดงาน */ }
    });
    next();
  };
}

module.exports = { guard, routes, audit, authorized, whoIs, isLoopback, viaProxy, clientIp, authEnabled, _test: { makeToken, readToken, resetAttempts: () => attempts.clear() } };
