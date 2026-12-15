// test/support/api.js — ตัวช่วยเรียก API สำหรับ integration test
//
// หลักจากหนังสือ (Aniche บทที่ 10): เทสต์ต้องเป็นอิสระต่อกัน สร้างข้อมูลที่ตัวเองใช้เอง
// และเก็บกวาดข้อมูลที่สร้างทุกครั้ง จึงมี create() กับ cleanup() ไว้ที่นี่ที่เดียว

const assert = require('node:assert/strict');
const fields = require('../../routes/tdata.fields');

const BASE = process.env.API_URL || 'http://localhost:8000/api/t-data';

// รหัสของการรันรอบนี้ ใช้เป็นคำนำหน้าเลขที่ต้นทุนทดสอบทุกแถว → ลบทิ้งได้ครบ และไม่ชนกับข้อมูลจริง
const RUN = 'TEST-' + (Date.now().toString(36) + Math.random().toString(36).slice(2, 4)).toUpperCase().slice(-8);
let seq = 0;

// เลขที่ต้นทุนที่ไม่ซ้ำกันสำหรับแต่ละเทสต์ (ยาวไม่เกิน 18 ตัว จึงไม่ชนขีดจำกัด 25 ตัวของคอลัมน์)
function key() {
  seq += 1;
  return `${RUN}-${seq}`;
}

const created = new Set();

async function request(method, path = '', { body, raw, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (raw !== undefined) {
    init.body = raw;
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers['Content-Type'] = init.headers['Content-Type'] || 'application/json';
  }
  const started = performance.now();
  const res = await fetch(BASE + path, init);
  const ms = performance.now() - started;
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  if (method === 'POST' && res.status === 201 && json && json.id !== undefined) created.add(json.id);
  return { status: res.status, body: json, text, ms };
}

const get = (path, opts) => request('GET', path, opts);
const post = (body, opts = {}) => request('POST', '', { body, ...opts });
const put = (id, body, opts = {}) => request('PUT', `/${id}`, { body, ...opts });
const del = (id) => request('DELETE', `/${id}`);

// สร้างแถวที่ถูกต้องหนึ่งแถว (ส่ง overrides เพื่อกำหนดค่าเฉพาะที่เทสต์สนใจ)
async function create(overrides = {}) {
  const body = { 'เลขที่ต้นทุน': key(), ...overrides };
  const res = await post(body);
  assert.equal(res.status, 201, `สร้างข้อมูลไม่สำเร็จ: ${res.status} ${res.text}`);
  return { id: res.body.id, body };
}

async function read(id) {
  const res = await get(`/${id}`);
  assert.equal(res.status, 200, `อ่านข้อมูล id ${id} ไม่ได้: ${res.status} ${res.text}`);
  return res.body;
}

// ลบทุกแถวที่เทสต์สร้าง + กวาดแถวที่ขึ้นต้นด้วยรหัสรอบนี้ที่อาจหลุดรอด
async function cleanup() {
  if (!(await canDelete().catch(() => false))) {
    if (created.size) console.log(`   ⚠️  API ปิด DELETE ไว้ — แถวทดสอบ ${created.size} แถว (เลขที่ต้นทุนขึ้นต้นด้วย ${RUN}) ยังอยู่ในฐานข้อมูล ให้ลบใน Access เอง`);
    created.clear();
    return;
  }
  for (const id of created) {
    try { await del(id); } catch {}
  }
  created.clear();
  // กวาดซ้ำจากรายการ (ช่วยได้เฉพาะเมื่อแถวทดสอบอยู่ใน 5,000 แถวแรก — ตารางจริงมีมากกว่านั้น
  // จึงพึ่งรายการ id ข้างบนเป็นหลัก)
  try {
    const list = await get(`?limit=5000`);
    if (list.status === 200) {
      for (const row of list.body) {
        if (String(row['เลขที่ต้นทุน'] || '').startsWith(RUN)) await del(row.ID);
      }
    }
  } catch {}
}

// API นี้เปิดให้ลบผ่าน DELETE ไหม (โปรเจกต์อาจปิด route นี้ไว้ไม่ให้ลบข้อมูลผ่าน API)
let deleteSupported;
async function canDelete() {
  if (deleteSupported === undefined) {
    const res = await request('DELETE', '/0');
    deleteSupported = res.body !== null && typeof res.body === 'object'; // route จริงตอบ JSON, ไม่มี route = หน้า HTML ของ Express
  }
  return deleteSupported;
}
const NO_DELETE = 'API ปิด DELETE ไว้ — ข้ามเทสต์ที่ต้องลบข้อมูล';

async function ensureServer() {
  try {
    await fetch(BASE + '?limit=1');
  } catch {
    throw new Error(`เชื่อมต่อ API ที่ ${BASE} ไม่ได้ — เปิด npm run dev ในอีกหน้าต่างก่อน`);
  }
}

// ---------- ทำค่าที่อ่านกลับจาก Access ให้อยู่ในรูปเดียวกันก่อนเทียบ ----------
// (driver อาจคืน Yes/No เป็น true/false หรือ -1/0 และคืนวันที่เป็นข้อความ)
function normBool(v) {
  if (v === true || v === 1 || v === -1 || v === '1' || v === '-1') return true;
  if (v === false || v === 0 || v === '0' || v === null) return false;
  return v;
}

function normDate(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) {
    const p = (n, w = 2) => String(n).padStart(w, '0');
    return `${p(v.getFullYear(), 4)}-${p(v.getMonth() + 1)}-${p(v.getDate())} ${p(v.getHours())}:${p(v.getMinutes())}:${p(v.getSeconds())}`;
  }
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return String(v);
  return `${m[1]}-${m[2]}-${m[3]} ${m[4] || '00'}:${m[5] || '00'}:${m[6] || '00'}`;
}

// ค่าที่ส่งไป → ค่าที่ควรอ่านกลับได้ (ตามกฎของ API: ตัดช่องว่าง, ค่าว่าง = null ฯลฯ)
function expected(field, sent) {
  if (sent === undefined) return undefined;
  if (field.type === 'boolean') return normBool(sent === '' || sent === null ? false : sent === 'true' ? true : sent === 'false' ? false : sent);
  if (sent === null || (typeof sent === 'string' && sent.trim() === '')) return null;
  if (field.type === 'date') return normDate(String(sent).trim());
  if (field.type === 'integer' || field.type === 'number') return Number(sent);
  if (field.type === 'memo') return String(sent);
  if (field.oneOf) return field.oneOf.find((v) => v.toLowerCase() === String(sent).trim().toLowerCase());
  return String(sent).trim();
}

function actual(field, v) {
  if (field.type === 'boolean') return normBool(v);
  if (field.type === 'date') return normDate(v);
  if ((field.type === 'integer' || field.type === 'number') && v !== null) return Number(v);
  if (v === '') return null;
  return v;
}

// ตรวจว่าทุก field ที่ส่งไปอ่านกลับมาได้ตรง (assertion แบบเข้ม ตามหลัก Aniche 10.1.5)
function assertSaved(row, sentBody) {
  for (const [name, sent] of Object.entries(sentBody)) {
    const field = fields.FIELDS.find((f) => f.name === name);
    if (!field) continue;
    assert.deepEqual(actual(field, row[name]), expected(field, sent),
      `คอลัมน์ "${name}" (${field.type}) ส่ง ${JSON.stringify(sent)} แต่อ่านได้ ${JSON.stringify(row[name])}`);
  }
}

// ข้อความ error ต้องไม่หลุดรายละเอียดภายในระบบ (Mohan บทที่ 7)
function assertNoLeak(res) {
  assert.doesNotMatch(res.text, /ODBC|SELECT |INSERT |UPDATE |DELETE FROM|node_modules|at .+\.js:\d+/i,
    `คำตอบหลุดรายละเอียดภายใน: ${res.text.slice(0, 200)}`);
}

module.exports = {
  BASE, RUN, key, request, get, post, put, del, create, read, cleanup, ensureServer, canDelete, NO_DELETE,
  normBool, normDate, expected, actual, assertSaved, assertNoLeak, fields,
};
