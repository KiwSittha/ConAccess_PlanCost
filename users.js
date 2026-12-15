// users.js — ผู้ใช้รายคนของ PlanCost (เก็บใน users.json ข้าง server.js)
//
// จัดการด้วย:  server\users.bat   หรือ   node tools/users.js <list|add|passwd|disable|enable|remove> [ชื่อ]
// ไฟล์เก็บแค่ค่า hash ของรหัส (scrypt) ไม่มีรหัสจริง · แก้ไฟล์แล้วมีผลทันที ไม่ต้องเปิด API ใหม่

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const FILE = () => process.env.USERS_FILE || path.join(__dirname, 'users.json');
const SCRYPT = { N: 16384, r: 8, p: 1 };
const NAME_RE = /^[\p{L}\p{M}\p{N}._-]{2,40}$/u;

let cache = null;
let cacheMtime = -1;

function load() {
  let mtime = 0;
  try { mtime = fs.statSync(FILE()).mtimeMs; } catch { /* ยังไม่มีไฟล์ */ }
  if (cache && mtime === cacheMtime) return cache;
  let data = { secret: '', users: [] };
  if (mtime) {
    try { data = JSON.parse(fs.readFileSync(FILE(), 'utf8')); } catch (err) { console.error('อ่าน users.json ไม่ได้:', err.message); }
  }
  if (!Array.isArray(data.users)) data.users = [];
  cache = data; cacheMtime = mtime;
  verified.clear();
  return cache;
}
function save(data) {
  if (!data.secret) data.secret = crypto.randomBytes(32).toString('base64url');
  const tmp = `${FILE()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, FILE());
  cache = null;
}

const key = (name) => String(name || '').trim().toLowerCase();
const find = (name) => load().users.find((u) => key(u.name) === key(name));

function hashPassword(pass, salt = crypto.randomBytes(16).toString('base64url')) {
  return { salt, hash: crypto.scryptSync(String(pass), salt, 32, SCRYPT).toString('base64url') };
}

// ผลตรวจที่ผ่านแล้วจำไว้ 10 นาที (scrypt ช้าโดยตั้งใจ ~50ms — โปรแกรมที่ส่งรหัสมากับทุกคำขอจะได้ไม่ช้า)
const verified = new Map();
function verify(name, pass) {
  const u = find(name);
  if (!u || u.disabled || !pass) {
    // ไม่มีผู้ใช้นี้ก็คำนวณ scrypt เหมือนกัน — ไม่อย่างนั้นเวลาตอบต่างกัน (~1ms vs ~40ms) จนเดาได้ว่าชื่อไหนมีจริง
    if (pass) crypto.scryptSync(String(pass), 'plancost-no-such-user', 32, SCRYPT);
    return false;
  }
  const k = crypto.createHash('sha256').update(`${u.name}\0${pass}\0${u.hash}`).digest('base64url');
  const hit = verified.get(k);
  if (hit && hit > Date.now()) return true;
  const got = crypto.scryptSync(String(pass), u.salt, 32, SCRYPT);
  const ok = crypto.timingSafeEqual(got, Buffer.from(u.hash, 'base64url'));
  if (ok) verified.set(k, Date.now() + 10 * 60000);
  return ok;
}

module.exports = {
  FILE,
  NAME_RE,
  count: () => load().users.filter((u) => !u.disabled).length,
  secret: () => load().secret || '',
  active: (name) => { const u = find(name); return !!u && !u.disabled; },
  canonical: (name) => (find(name) || {}).name || name,
  // เปลี่ยนรหัส / ปิดสิทธิ์ → ค่านี้เปลี่ยน → cookie เดิมของคนนั้นใช้ไม่ได้
  fingerprint: (name) => { const u = find(name); return u ? `${u.hash.slice(0, 16)}${u.disabled ? '!' : ''}` : 'x'; },
  verify,
  list: () => load().users.map(({ name, disabled, created, changed }) => ({ name, disabled: !!disabled, created, changed })),
  add(name, pass) {
    name = String(name || '').trim();
    if (!NAME_RE.test(name)) throw new Error('ชื่อผู้ใช้ 2–40 ตัว ใช้ตัวอักษร ตัวเลข . _ - ได้ (ไม่มีช่องว่าง)');
    if (find(name)) throw new Error(`มีผู้ใช้ ${name} อยู่แล้ว`);
    if (String(pass || '').length < 6) throw new Error('รหัสผ่านอย่างน้อย 6 ตัว');
    const data = load();
    data.users.push({ name, ...hashPassword(pass), created: new Date().toISOString() });
    save(data);
  },
  setPassword(name, pass) {
    if (String(pass || '').length < 6) throw new Error('รหัสผ่านอย่างน้อย 6 ตัว');
    const data = load(); const u = data.users.find((x) => key(x.name) === key(name));
    if (!u) throw new Error(`ไม่มีผู้ใช้ ${name}`);
    Object.assign(u, hashPassword(pass), { changed: new Date().toISOString() });
    save(data);
  },
  setDisabled(name, disabled) {
    const data = load(); const u = data.users.find((x) => key(x.name) === key(name));
    if (!u) throw new Error(`ไม่มีผู้ใช้ ${name}`);
    u.disabled = !!disabled; u.changed = new Date().toISOString();
    save(data);
  },
  remove(name) {
    const data = load(); const before = data.users.length;
    data.users = data.users.filter((x) => key(x.name) !== key(name));
    if (data.users.length === before) throw new Error(`ไม่มีผู้ใช้ ${name}`);
    save(data);
  },
};
