// excel/warm.js — ปุ่ม "เปิด Excel ค้างไว้": เปิด Excel หนึ่งตัวรอไว้ให้สร้าง PDF ได้เร็วขึ้น
//
// ปิดอยู่ (ค่าเริ่มต้น) = สร้าง PDF แบบเดิม เปิด Excel ใหม่ทุกครั้ง (~7 วินาที)
// เปิดอยู่            = Excel และสำเนาไฟล์ .xlsm เปิดรอไว้แล้ว เหลือแค่เขียนค่า คำนวณ export (~2 วินาที)
//                       แต่ Excel จะกินหน่วยความจำค้างไว้จนกว่าจะกดปิด หรือปิดโปรแกรม API
//
// ถ้า Excel ตัวที่เปิดค้างมีปัญหา (ถูกปิดไป ค้าง ฯลฯ) engine จะกลับไปใช้แบบเดิมให้เอง และสถานะจะกลายเป็น "ปิด"
// ตัวทำงานจริงคือ excel/excel-worker.ps1

const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const SCRIPT = path.join(__dirname, 'excel-worker.ps1');
const START_TIMEOUT_MS = 90000;

let proc = null;        // process ของ PowerShell worker
let phase = 'off';      // off | starting | on | stopping
let busy = false;       // กำลังสร้าง PDF
let prepared = false;   // สำเนาไฟล์ .xlsm เปิดรองานถัดไปแล้ว
let since = Date.now();
let lastError = '';
let jobs = 0;
let lastMs = 0;
let excelPid = 0;
let fake = false;       // engine จำลอง (เทสต์): จำสถานะอย่างเดียว ไม่เปิด Excel จริง

let buf = '';
let waiters = [];       // [{ word, resolve, reject, timer }]
let stderrTail = '';

function setPhase(s) { phase = s; since = Date.now(); }

// state: off | starting | ready | preparing (เปิดไฟล์ใหม่รองานถัดไป) | busy | stopping
function stateName() {
  if (phase !== 'on') return phase;
  if (fake) return 'ready';
  return busy ? 'busy' : prepared ? 'ready' : 'preparing';
}

function status() {
  return { on: phase !== 'off', state: stateName(), since: new Date(since).toISOString(), jobs, lastMs, pid: excelPid || null, error: lastError || null };
}

// ส่งงานให้ Excel ที่เปิดค้างได้ไหม (ตอนกำลังเปิดไฟล์รองานถัดไปก็ส่งได้ worker จะรับต่อเมื่อพร้อม)
function canRun() { return phase === 'on' && !fake && !!proc; }

function waitFor(word, ms) {
  return new Promise((resolve, reject) => {
    const w = { word, resolve, reject };
    w.timer = setTimeout(() => {
      waiters = waiters.filter((x) => x !== w);
      reject(Object.assign(new Error(`Excel ไม่ตอบใน ${Math.round(ms / 1000)} วินาที`), { timeout: true }));
    }, ms);
    waiters.push(w);
  });
}

function onLine(line) {
  const [word, arg] = line.split(' ');
  if (word === 'READY') { prepared = true; excelPid = Number(arg) || excelPid; }
  if (word === 'DONE') busy = false;
  const i = waiters.findIndex((w) => w.word === word);
  if (i >= 0) { const [w] = waiters.splice(i, 1); clearTimeout(w.timer); w.resolve(line); }
}

function failAll(err) {
  for (const w of waiters) { clearTimeout(w.timer); w.reject(err); }
  waiters = [];
}

function kill() {
  const p = proc;
  if (excelPid) { try { spawn('taskkill', ['/PID', String(excelPid), '/F'], { windowsHide: true }); } catch { /* ปิดไปแล้ว */ } }
  if (p) { try { spawn('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }); } catch { /* ปิดไปแล้ว */ } }
}

// template = ไฟล์ .xlsm ต้นฉบับ
async function start({ template, fakeMode = false } = {}) {
  if (phase === 'on' || phase === 'starting') return status();
  lastError = '';
  if (fakeMode) { fake = true; setPhase('on'); return status(); }
  fake = false;
  setPhase('starting');
  busy = false; prepared = false;
  const workDir = path.join(os.tmpdir(), `plancost-warm-${crypto.randomUUID()}`);
  // PLANCOST_WORKER_CMD (JSON array) = ใช้ตัวจำลองแทน PowerShell ตอนเทสต์บนเครื่องที่ไม่มี Excel
  const cmd = process.env.PLANCOST_WORKER_CMD ? JSON.parse(process.env.PLANCOST_WORKER_CMD) : ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT];
  const p = spawn(cmd[0], [...cmd.slice(1), '-Template', template, '-WorkDir', workDir], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  proc = p;
  buf = ''; stderrTail = ''; excelPid = 0;
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) onLine(line); }
  });
  p.stderr.setEncoding('utf8');
  p.stderr.on('data', (d) => { stderrTail = (stderrTail + d).slice(-600); });
  p.stdin.on('error', () => { /* worker ปิดไปแล้ว */ });
  const ended = (why) => {
    if (proc !== p) return;
    proc = null; excelPid = 0; busy = false; prepared = false;
    if (phase !== 'stopping') lastError = (stderrTail.trim() || why).slice(0, 300);
    setPhase('off');
    failAll(Object.assign(new Error(lastError || 'Excel ที่เปิดค้างไว้ปิดไปแล้ว'), { workerDied: true }));
  };
  p.on('error', (err) => ended(err.message));
  p.on('exit', (code) => ended(`Excel ปิดตัว (code ${code})`));
  try {
    await waitFor('READY', START_TIMEOUT_MS);
  } catch (err) {
    lastError = err.message;
    kill();
    proc = null;
    setPhase('off');
    throw err;
  }
  if (proc === p) setPhase('on');
  return status();
}

async function stop() {
  fake = false;
  const p = proc;
  if (!p) { setPhase('off'); return status(); }
  setPhase('stopping');
  const exited = new Promise((resolve) => p.once('exit', resolve));
  try { p.stdin.write('quit\n'); } catch { /* ปิดไปแล้ว */ }
  let timer;
  const t = await Promise.race([exited.then(() => 'ok'), new Promise((r) => { timer = setTimeout(() => r('timeout'), 15000); })]);
  clearTimeout(timer);
  if (t === 'timeout') kill();
  proc = null; excelPid = 0; busy = false; prepared = false;
  setPhase('off');
  return status();
}

// ส่งงาน (path ของ job.json) ให้ Excel ที่เปิดค้างไว้ — รอจนเขียนผลลง result เสร็จ
// ใช้ผ่านคิวของ engine เท่านั้น (ทีละงาน)
async function run(jobFile, timeoutMs) {
  if (!canRun()) throw Object.assign(new Error('Excel ยังไม่ได้เปิดค้างไว้'), { workerDied: true });
  const t0 = Date.now();
  busy = true; prepared = false;
  const done = waitFor('DONE', timeoutMs + START_TIMEOUT_MS); // รวมเวลาที่อาจต้องรอเปิดไฟล์ใหม่
  proc.stdin.write(jobFile + '\n');
  try {
    await done;
  } catch (err) {
    if (err.timeout) { lastError = err.message; kill(); }
    throw err;
  }
  jobs++;
  lastMs = Date.now() - t0;
  return true;
}

module.exports = { start, stop, status, canRun, run, isFake: () => fake };
