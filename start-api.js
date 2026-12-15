// start-api.js — เปิด API และเปิดใหม่อัตโนมัติถ้า API ล่ม
//
// ทำไมต้องมี: driver ODBC ของ Access บางครั้งทำให้ทั้ง process ปิดตัวไปเลย (เช่น ตอนมีคนบันทึก
// โครงสร้างตารางใน Design View ระหว่างที่ API ใช้งานอยู่) ซึ่งโค้ด JavaScript ดักไม่ได้
// ตัวนี้จะเปิด server.js ใหม่ให้เอง และบันทึกเวลา/รหัสที่ล่มไว้ใน logs/crash.log
//
// ใช้งาน:  npm run serve        (ใช้แทน npm start ตอนใช้งานจริง)
//          npm run dev          (ตอนเขียนโค้ด ยังใช้แบบเดิม)

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const LOG_DIR = path.join(__dirname, 'logs');
const LOG_FILE = path.join(LOG_DIR, 'crash.log');
const MIN_DELAY = 1000;
const MAX_DELAY = 30000;
const STABLE_MS = 60000; // ทำงานได้เกิน 1 นาทีถือว่าเสถียร รีเซ็ตเวลารอกลับเป็น 1 วินาที

let delay = MIN_DELAY;
let child = null;
let stopping = false;

function log(msg) {
  const line = `${new Date().toISOString()} ${msg}`;
  console.error(line);
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch {}
}

// รหัสออกของ Windows ที่บอกว่าล่มจากโค้ดระดับ native (เช่น driver ODBC)
function describeExit(code, signal) {
  if (signal) return `signal ${signal}`;
  if (code === null || code === undefined) return 'ไม่ทราบสาเหตุ';
  const hex = '0x' + (code >>> 0).toString(16).toUpperCase();
  const known = {
    '0xC0000005': 'Access violation — น่าจะล่มใน driver ODBC',
    '0xC0000409': 'Stack buffer overrun — น่าจะล่มใน driver ODBC',
    '0xC0000374': 'Heap corruption — น่าจะล่มใน driver ODBC',
  };
  return `code ${code} (${hex})${known[hex] ? ' ' + known[hex] : ''}`;
}

function start() {
  const startedAt = Date.now();
  child = spawn(process.execPath, [path.join(__dirname, 'server.js')], { stdio: 'inherit', cwd: __dirname });

  child.on('exit', (code, signal) => {
    child = null;
    if (stopping) return;
    const ranFor = Date.now() - startedAt;
    delay = ranFor > STABLE_MS ? MIN_DELAY : Math.min(delay * 2, MAX_DELAY);
    log(`API หยุดทำงาน หลังทำงานไป ${Math.round(ranFor / 1000)} วินาที — ${describeExit(code, signal)} → เปิดใหม่ใน ${delay / 1000} วินาที`);
    setTimeout(start, delay);
  });
}

function stop() {
  stopping = true;
  if (child) child.kill();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

start();
