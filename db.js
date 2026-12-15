// db.js — การเชื่อมต่อ Access (ปกติไม่ต้องแก้ไฟล์นี้)
//
// ใช้ connection เดียว และให้ทุกคำสั่ง SQL เข้าคิวทำทีละคำสั่ง
// เพราะ driver ของ Access ไม่รองรับการใช้งานหลาย connection พร้อมกันจากหลาย thread
// (ใช้ pool แล้วมีโอกาสทำให้ทั้ง process ล่มตอนมีคำขอเข้ามาพร้อมกัน)
const odbc = require('odbc');

const { DB_PATH, DB_READONLY = '0' } = process.env;

const connectionString =
  `Driver={Microsoft Access Driver (*.mdb, *.accdb)};Dbq=${DB_PATH};` +
  (DB_READONLY === '1' ? 'ReadOnly=1;' : '');

let conn = null;

// ---------- สถานะ Access (ให้ log และหน้าสถานะรู้ว่าใช้ได้ไหม ตั้งแต่เมื่อไร) ----------
const { log, duration, format } = require('./logger');
const state = { ok: null, since: Date.now(), lastOk: 0, lastError: null, errors: 0, pending: 0, queries: 0 };
function markOk() {
  const now = Date.now();
  if (state.ok === false) log.info(`Access กลับมาใช้ได้แล้ว — ใช้ไม่ได้ไป ${duration(now - state.since)} (ผิดพลาด ${state.errors} ครั้ง)`);
  else if (state.ok === null) log.info('เชื่อมต่อ Access ได้แล้ว');
  if (state.ok !== true) { state.ok = true; state.since = now; state.errors = 0; }
  state.lastOk = now;
}
function markDown(err) {
  const now = Date.now();
  state.errors += 1;
  state.lastError = { time: now, text: format([err]).slice(0, 300) };
  if (state.ok !== false) {
    log.warn(`Access ใช้ไม่ได้: ${state.lastError.text}`);
    state.ok = false; state.since = now;
  }
}

async function getConnection() {
  if (!conn) conn = await odbc.connect(connectionString);
  return conn;
}

async function connect() {
  try { await getConnection(); markOk(); } catch (err) { markDown(err); throw err; }
}

// ---------- คิว: ทำทีละงาน ----------
let queue = Promise.resolve();
function enqueue(task) {
  state.pending += 1;
  const run = queue.then(task, task);
  queue = run.catch(() => {}); // งานที่ error ไม่ทำให้คิวค้าง
  run.then(() => { state.pending -= 1; }, () => { state.pending -= 1; });
  return run;
}

// แปลง ? เป็นค่าจริงแบบปลอดภัย (อยู่ใน sql.js)
const { formatSql } = require('./sql');
const { classify } = require('./db-errors');

// รันคำสั่งบน connection — ถ้าไฟล์ถูกล็อกหรือ connection หลุด จะปิด connection นี้ทิ้ง
// แล้วเปิดใหม่ในคำขอถัดไป (ไม่ต้องรีสตาร์ต API เมื่อไฟล์กลับมาใช้ได้)
async function run(sql) {
  let c;
  try { c = await getConnection(); } catch (err) { markDown(err); throw err; }
  try {
    const r = await c.query(sql);
    state.queries += 1;
    markOk();
    return r;
  } catch (err) {
    if (classify(err).resetConnection) {
      markDown(err); // ไฟล์ถูกล็อก / การเชื่อมต่อหลุด = Access ใช้ไม่ได้ (error อื่น เช่น ผิด Validation Rule ไม่นับ)
      conn = null;
      try { await c.close(); } catch {}
    } else markOk();
    throw err;
  }
}

// ---------- ฟังก์ชันที่ route ใช้ ----------
// ใช้ AsyncLocalStorage จำว่าโค้ดตอนนี้อยู่ใน withLock หรือไม่ (แยกตามคำขอ ไม่ปนกัน)
const { AsyncLocalStorage } = require('node:async_hooks');
const lockCtx = new AsyncLocalStorage();

// ถ้าอยู่ใน withLock อยู่แล้ว รันเลย ถ้าไม่ใช่ ให้เข้าคิว
const runInQueue = (task) => (lockCtx.getStore() ? task() : enqueue(task));

// รันคำสั่ง SQL — คืนค่าเป็น array ของแถว และ .count = จำนวนแถวที่ถูกแก้ (UPDATE/DELETE)
// ตัวอย่าง: await query('SELECT * FROM [T-Data] WHERE [ID] = ?', [5])
async function query(sql, params = []) {
  const text = formatSql(sql, params);
  return runInQueue(async () => {
    const result = await run(text);
    const rows = Array.from(result);
    rows.count = result.count;
    return rows;
  });
}

// INSERT แล้วคืน ID ของแถวที่เพิ่งเพิ่ม
async function insertAndGetId(sql, params = []) {
  const text = formatSql(sql, params);
  return runInQueue(async () => {
    await run(text);
    const r = await run('SELECT @@IDENTITY AS id');
    return r[0].id;
  });
}

// ทำหลายคำสั่งต่อกันโดยไม่มีคำขออื่นแทรกกลาง (เช่น เช็กข้อมูลซ้ำ แล้วบันทึก)
function withLock(task) {
  return runInQueue(() => lockCtx.run(true, task));
}

// สถานะสำหรับ log และหน้าสถานะ
const status = () => ({ ...state, lastError: state.lastError && { ...state.lastError } });

module.exports = {
  status,
  connect,
  query,
  insertAndGetId,
  withLock,
  queueWrite: withLock, // ชื่อเดิมที่ routes ใช้อยู่
};
