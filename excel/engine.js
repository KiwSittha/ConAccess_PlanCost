// excel/engine.js — สร้าง PDF ใบสอบถามต้นทุน / ใบสอบถามการผลิต ด้วย Excel ตัวจริง
//
// ขั้นตอน: ตรวจค่าที่ส่งมากับ plancost.spec.json → แปลงเป็นรายการเขียนเซลล์ → คัดลอกไฟล์ .xlsm ต้นฉบับไปไว้ชั่วคราว
//          → ให้ PowerShell สั่ง Excel เขียนค่า คำนวณสูตร ตรวจชีต Check Err แล้ว export PDF → ลบไฟล์ชั่วคราว
// ใช้ Excel ทีละงาน (Excel ผ่าน COM ทำงานพร้อมกันหลายงานไม่ได้ดี)

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const DIR = __dirname;
const TEMPLATE = path.join(DIR, 'PlanCost2020UI-Rev10.xlsm');
const SCRIPT = path.join(DIR, 'render-pdf.ps1');
const spec = require('./plancost.spec.json');
const warm = require('./warm');

const REPORTS = {
  // baseZoom = % ย่อของชีตในแม่แบบ, breakRow = แถวแรกของหน้า 2 (ต้นทุน: หลังบรรทัด "EN-F-033 ... 1/2" ที่ T63)
  // fitWidth = ย่อแบบพอดีความกว้างหน้าเหมือนใบต้นทุน (แม่แบบใบการผลิตตั้ง 82% ตายตัว ตารางเลยเล็กกว่า)
  // printArea = ช่วงที่พิมพ์ (ตารางใบการผลิตอยู่ที่ A–T แถว 1–116 คอลัมน์ V–W ว่าง ถ้านับรวมตารางจะถูกย่อ)
  cost: { sheet: 'ต้นทุน', selector: 1, title: 'ใบสอบถามราคาต้นทุน', baseZoom: 84, breakRow: 64 },
  production: { sheet: 'ใบสอบถามการผลิต', selector: 2, title: 'ใบสอบถามการผลิต', baseZoom: 82, breakRow: 63, fitWidth: true, printArea: '$A$1:$U$116' },
};
const REPORT_SELECTOR_CELL = 'Setup!F3'; // ปุ่ม "สอบถามต้นทุน / สอบถามการผลิต" บนหน้าแรก

// เซลล์ในชีต Check Err ที่ปุ่ม Report ใน Excel ใช้ตรวจ (ok = TRUE/FALSE, msg = ข้อความเตือน)
const CHECKS = [
  ['SELLER', 'S7', 'U6'], ['REFERENCE', 'S18', 'U17'], ['TECHNICAL DATA', 'S24', 'U23'],
  ['GUARANTEED', 'S31', 'U30'], ['ACCESSORIES', 'S47', 'U46'], ['OTHER', 'S63', 'U62'],
  ['TEST', 'S74', 'U73'], ['PACKING', 'S83', 'U82'], ['TRANSPORT', 'S90', 'U89'],
  ['ETC', 'S96', 'U95'], ['APPROVE', 'S107', 'U106'],
].map(([title, ok, msg]) => ({ title, ok, msg }));

const TEXT_MAX = 1000;
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?$/; // ไม่นับเลขที่ขึ้นต้นด้วย 0 เช่น รหัส 0261000000 (จะเสียเลข 0 ข้างหน้า)
const TIMEOUT_MS = Number(process.env.PLANCOST_TIMEOUT_MS) || 120000;

// ---------- ทำให้เร็วขึ้น (ปิดได้ด้วย PLANCOST_FAST=0 ใน .env) ----------
// 1) ไม่เขียนเซลล์ที่ค่าตรงกับไฟล์แม่แบบอยู่แล้ว (ดู excel/template-defaults.json, สร้างด้วย tools/gen-template-defaults.py)
//    ถ้าไฟล์ .xlsm ถูกแก้แต่ไม่ได้สร้าง template-defaults.json ใหม่ (sha256 ไม่ตรง) จะเขียนทุกเซลล์เหมือนเดิม
// 2) ปิดการคำนวณอัตโนมัติของ Excel ระหว่างเขียน แล้วคำนวณทั้งไฟล์ครั้งเดียวตอนท้าย (ผลเหมือนเดิม เพราะท้ายสุดสั่ง CalculateFull อยู่แล้ว)
const fastEnabled = () => process.env.PLANCOST_FAST !== '0';
// ตารางกลางหน้ากระดาษตอน export PDF (ตรวจกับ Excel จริงแล้ว: ขนาดและการแบ่งหน้าเหมือนเดิม) · ปิดได้ด้วย PLANCOST_CENTER=0
// ขนาดตารางใน PDF เทียบกับแม่แบบ (%): PLANCOST_PDF_SCALE (ค่าเริ่มต้น 92)
let defaults = null;
try { defaults = require('./template-defaults.json'); } catch { defaults = null; }
let templateOk = null; // null = ยังไม่ได้ตรวจ sha256
async function templateMatches() {
  if (templateOk !== null) return templateOk;
  try {
    const hash = crypto.createHash('sha256').update(await fsp.readFile(TEMPLATE)).digest('hex');
    templateOk = !!defaults && hash === defaults.sha256;
    if (!templateOk) console.warn(new Date().toISOString(), 'template-defaults.json ไม่ตรงกับไฟล์ .xlsm — เขียนทุกเซลล์ (ช้ากว่าเดิม) รัน python tools/gen-template-defaults.py เพื่อแก้');
  } catch { templateOk = false; }
  return templateOk;
}
// เขียนเซลล์นี้จำเป็นไหม (ค่าเดียวกับแม่แบบ = ไม่ต้องเขียน) — เซลล์ในแม่แบบที่เป็นสูตรจะเขียนเสมอ ยกเว้นเขียนสูตรเดิมกลับ
function sameAsTemplate(w) {
  const d = defaults && defaults.cells[`${w.sheet}!${w.cell}`];
  if (!d) return false;
  if (w.kind === 'formula') return d.f === w.value;
  if ('f' in d) return false;
  if (w.kind === 'empty') return d.v === null;
  if (w.kind === 'number') return typeof d.v === 'number' && d.v === w.value;
  if (w.kind === 'bool') return d.v === w.value;
  if (w.kind === 'text') return d.v === w.value;
  return false;
}
function trimWrites(writes) {
  return writes.filter((w) => !sameAsTemplate(w));
}

const inputsById = new Map(spec.inputs.map((i) => [i.id, i]));
const groups = new Map(); // link → จำนวนตัวเลือกของปุ่มกลุ่มเดียวกัน
const checks = new Set();
const selects = new Map(); // link → จำนวนตัวเลือก
for (const c of spec.controls) {
  if (c.kind === 'radio') groups.set(c.link, Math.max(groups.get(c.link) || 0, c.value));
  if (c.kind === 'check') checks.add(c.link);
  if (c.kind === 'select') selects.set(c.link, c.options.length);
}

// ตัวเลือกที่มีในโปรแกรมแต่ไม่มีใน dropdown ของ Excel
// ชนิดตัวนำ "อื่นๆ" (ตัวที่ 3): Excel มีแค่ ทองแดง / อลูมิเนียม → เขียนข้อความ "อื่นๆ" ทับช่องที่ใบรายงานดึงไปแสดง (Setup!K33)
const EXTRA_SELECT_OPTIONS = {
  'Setup!K34': [{ label: 'อื่นๆ', writes: [{ sheet: 'Setup', cell: 'K33', kind: 'text', value: 'อื่นๆ' }] }],
};

// ปุ่มเลือกที่มีในโปรแกรมแต่ไม่มีใน Excel
// ROUTINE TEST "มอก.384" (ปุ่มที่ 4): Excel มีแค่ IEC / ANSI-IEEE / อื่นๆ → เขียนข้อความทับช่องที่ใบรายงานดึงไปแสดง (Setup!G123)
const EXTRA_RADIO_OPTIONS = {
  'Setup!E124': [{ label: 'มอก.384', writes: [{ sheet: 'Setup', cell: 'G123', kind: 'text', value: 'มอก.384' }] }],
};

class InputError extends Error {
  constructor(errors) {
    super('ข้อมูลไม่ถูกต้อง');
    this.errors = errors;
  }
}

const splitRef = (ref) => {
  const i = ref.lastIndexOf('!');
  return { sheet: ref.slice(0, i).replace(/^'|'$/g, ''), cell: ref.slice(i + 1) };
};

// ---------- ตรวจค่าและสร้างรายการเขียนเซลล์ ----------
// payload = { report: 'cost'|'production', inputs: { N2: 'ข้อความ', ... }, controls: { 'Setup!F46': 2, 'Setup!F17': true, ... }, force }
// ช่องที่ไม่ได้ส่งมา = ใช้ค่าในไฟล์ต้นฉบับตามเดิม
function buildJob(payload) {
  const errors = {};
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new InputError({ body: 'ต้องเป็น JSON object' });
  const report = REPORTS[payload.report];
  if (!report) errors.report = 'ต้องเป็น cost หรือ production';

  const writes = [];
  const inputs = payload.inputs || {};
  const controls = payload.controls || {};
  if (typeof inputs !== 'object' || Array.isArray(inputs)) errors.inputs = 'ต้องเป็น object';
  if (typeof controls !== 'object' || Array.isArray(controls)) errors.controls = 'ต้องเป็น object';
  if (Object.keys(errors).length) throw new InputError(errors);

  for (const [id, raw] of Object.entries(inputs)) {
    const field = inputsById.get(id);
    if (!field) { errors[id] = 'ไม่มีช่องนี้ในฟอร์ม'; continue; }
    if (field.locked) { errors[id] = 'ช่องนี้ล็อกไว้ใน Excel (Protect Sheet) แก้ไม่ได้'; continue; }
    const target = { sheet: spec.sheet, cell: field.id };
    if (raw === null || raw === undefined || raw === '') {
      // ว่าง → ใช้สูตรเดิมของช่องนั้น (ข้อความแนะนำ/ค่าจากตัวเลือก) หรือเคลียร์ถ้าไม่มีสูตร
      writes.push(field.formula ? { ...target, kind: 'formula', value: field.formula } : { ...target, kind: 'empty' });
      continue;
    }
    if (typeof raw !== 'string' && typeof raw !== 'number') { errors[id] = 'ต้องเป็นข้อความหรือตัวเลข'; continue; }
    const value = String(raw);
    if (value.length > TEXT_MAX) { errors[id] = `ยาวเกิน ${TEXT_MAX} ตัวอักษร`; continue; }
    if (CONTROL_CHARS.test(value)) { errors[id] = 'มีอักขระควบคุมที่ไม่อนุญาต'; continue; }
    // ตัวเลขล้วน → เก็บเป็นตัวเลข (สูตรใน Excel ใช้คำนวณต่อ เช่น หา Loss ตาม KVA)
    // อย่างอื่น → เก็บเป็นข้อความเสมอ แม้ขึ้นต้นด้วย = ก็จะไม่กลายเป็นสูตร
    writes.push(NUMBER.test(value.trim()) ? { ...target, kind: 'number', value: Number(value.trim()) } : { ...target, kind: 'text', value });
  }

  for (const [link, raw] of Object.entries(controls)) {
    if (link === REPORT_SELECTOR_CELL) continue; // กำหนดจาก payload.report
    const { sheet, cell } = splitRef(link);
    if (groups.has(link)) {
      const base = groups.get(link);
      const extra = EXTRA_RADIO_OPTIONS[link] || [];
      if (!Number.isInteger(raw) || raw < 1 || raw > base + extra.length) { errors[link] = `ต้องเป็นเลข 1–${base + extra.length}`; continue; }
      writes.push({ sheet, cell, kind: 'number', value: raw });
      if (raw > base) writes.push(...extra[raw - base - 1].writes);
    } else if (selects.has(link)) {
      const base = selects.get(link);
      const extra = EXTRA_SELECT_OPTIONS[link] || [];
      if (!Number.isInteger(raw) || raw < 1 || raw > base + extra.length) { errors[link] = `ต้องเป็นเลข 1–${base + extra.length}`; continue; }
      writes.push({ sheet, cell, kind: 'number', value: raw });
      if (raw > base) writes.push(...extra[raw - base - 1].writes);
    } else if (checks.has(link)) {
      if (typeof raw !== 'boolean') { errors[link] = 'ต้องเป็น true หรือ false'; continue; }
      writes.push({ sheet, cell, kind: 'bool', value: raw });
    } else {
      errors[link] = 'ไม่มีตัวเลือกนี้ในฟอร์ม';
    }
  }

  if (Object.keys(errors).length) throw new InputError(errors);
  const sel = splitRef(REPORT_SELECTOR_CELL);
  writes.push({ ...sel, kind: 'number', value: report.selector });
  return { report, writes, force: payload.force === true };
}

// ---------- คิว: Excel ทีละงาน ----------
let queue = Promise.resolve();
const enqueue = (task) => {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
};

function runPowerShell(jobFile) {
  return new Promise((resolve, reject) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Job', jobFile], { windowsHide: true });
    let stderr = '';
    ps.stderr.on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => {
      spawn('taskkill', ['/PID', String(ps.pid), '/T', '/F'], { windowsHide: true });
      reject(Object.assign(new Error('Excel ใช้เวลานานเกินไป'), { timeout: true }));
    }, TIMEOUT_MS);
    ps.on('error', (err) => { clearTimeout(timer); reject(err); });
    ps.on('exit', () => { clearTimeout(timer); resolve(stderr); });
  });
}

// engine จริง (Windows + Excel)
async function excelEngine(job) {
  const id = crypto.randomUUID();
  const tmp = path.join(os.tmpdir(), `plancost-${id}`);
  await fsp.mkdir(tmp, { recursive: true });
  const files = {
    workbook: path.join(tmp, 'plancost.xlsm'),
    output: path.join(tmp, 'report.pdf'),
    result: path.join(tmp, 'result.json'),
    job: path.join(tmp, 'job.json'),
  };
  try {
    const t0 = Date.now();
    const fast = fastEnabled() && (await templateMatches());
    const writes = fast ? trimWrites(job.writes) : job.writes;
    await fsp.writeFile(files.job, JSON.stringify({
      workbook: files.workbook, output: files.output, result: files.result,
      sheet: job.report.sheet, from: 1, to: 2, writes, checks: CHECKS, force: job.force, manualCalc: fastEnabled(), center: process.env.PLANCOST_CENTER !== '0', scale: Number(process.env.PLANCOST_PDF_SCALE) || 92, baseZoom: job.report.baseZoom, breakRow: job.report.breakRow, fitWidth: !!job.report.fitWidth, printArea: job.report.printArea || '',
    }), 'utf8');
    let t1 = Date.now();
    let stderr = '';
    let usedWarm = false;
    if (warm.canRun()) {
      // Excel เปิดค้างไว้ (ปุ่มในโปรแกรม) — ไฟล์ .xlsm เปิดรอไว้แล้วในตัว worker
      try {
        await warm.run(files.job, TIMEOUT_MS);
        usedWarm = true;
      } catch (err) {
        if (err.timeout) throw Object.assign(new Error('Excel ใช้เวลานานเกินไป'), { timeout: true });
        console.warn(new Date().toISOString(), 'Excel ที่เปิดค้างไว้ใช้ไม่ได้ — สร้างแบบเดิมแทน:', err.message);
        await fsp.rm(files.result, { force: true }).catch(() => {});
        t1 = Date.now();
      }
    }
    if (!usedWarm) {
      await fsp.copyFile(TEMPLATE, files.workbook);
      stderr = await runPowerShell(files.job);
    }
    const t2 = Date.now();
    let result;
    try {
      result = JSON.parse((await fsp.readFile(files.result, 'utf8')).replace(/^﻿/, ''));
    } catch {
      throw new Error(`Excel ไม่ส่งผลลัพธ์กลับ ${stderr.slice(0, 300)}`);
    }
    if (result.fatal) throw new Error(`Excel: ${result.fatal}`);
    // เวลาแต่ละขั้น (ms): prep = คัดลอกไฟล์ + เตรียมงาน, powershell = เปิด/ปิด PowerShell และ Excel (เวลาที่เหลือนอกขั้นที่จับไว้)
    const inside = result.timings || {};
    const sumInside = Object.values(inside).reduce((a, b) => a + (Number(b) || 0), 0);
    const timings = { prep: t1 - t0, powershell: Math.max(0, t2 - t1 - sumInside), ...inside, total: Date.now() - t0, writes: writes.length, writesSkipped: job.writes.length - writes.length, fast: fastEnabled(), warm: usedWarm };
    console.log(new Date().toISOString(), 'PDF', job.report.sheet, Object.entries(timings).map(([k, v]) => `${k}=${v}`).join(' '));
    // PowerShell 5.1 อาจแปลงรายการที่มีตัวเดียวเป็น object เดี่ยว → ทำให้เป็น array เสมอ
    const list = (x) => [].concat(x || []);
    if (!result.ok) return { ok: false, errors: list(result.errors), timings };
    return { ok: true, pdf: await fsp.readFile(files.output), warnings: list(result.warnings), timings };
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

// engine จำลอง (ใช้ทดสอบบนเครื่องที่ไม่มี Excel): คืน PDF เล็กๆ ที่ฝังรายการเขียนเซลล์ไว้ให้เทสต์ตรวจได้
async function fakeEngine(job) {
  // PLANCOST_FAKE_DELAY_MS = จำลองเวลาที่ Excel ใช้ (ไว้ทดสอบคิว)
  const delay = Number(process.env.PLANCOST_FAKE_DELAY_MS) || 0;
  if (delay) await new Promise((ok) => setTimeout(ok, delay));
  const body = JSON.stringify({ sheet: job.report.sheet, writes: job.writes });
  const pdf = Buffer.from(`%PDF-1.4\n% plancost fake engine\n% ${Buffer.from(body).toString('base64')}\n%%EOF\n`);
  return { ok: true, pdf, warnings: [] };
}

function engineName() {
  if (process.env.PLANCOST_ENGINE) return process.env.PLANCOST_ENGINE;
  return process.platform === 'win32' ? 'excel' : 'none';
}

// ---------- Excel เปิดค้างอัตโนมัติ ----------
// PLANCOST_WARM=auto (ค่าเริ่มต้น): มีคนสร้าง PDF → เปิด Excel ค้างไว้ (ใบแรก ~6 วินาที ใบต่อไป ~1 วินาที)
//   ไม่มีใครสร้าง PDF นาน PLANCOST_WARM_IDLE_MIN นาที (ค่าเริ่มต้น 30) → ปิด Excel คืนหน่วยความจำ
// PLANCOST_WARM=off: ไม่เปิดค้าง สร้างแบบเดิมทุกครั้ง (~7 วินาที)
// ผู้ใช้ไม่ต้องกดอะไร และไม่มีใครปิดทับคนอื่นได้
const warmMode = () => (process.env.PLANCOST_WARM === 'off' ? 'off' : 'auto');
const idleMs = () => Number(process.env.PLANCOST_WARM_IDLE_MS) || (Number(process.env.PLANCOST_WARM_IDLE_MIN) || 30) * 60000;
const RETRY_AFTER_FAIL_MS = 10 * 60000;   // เปิดค้างไม่สำเร็จ → สร้างแบบเดิมไปก่อน แล้วค่อยลองใหม่ใน 10 นาที
let idleTimer = null;
let idleUntil = 0;
let lastWarmFail = 0;

function armIdle() {
  clearTimeout(idleTimer);
  idleUntil = Date.now() + idleMs();
  idleTimer = setTimeout(() => {
    idleTimer = null; idleUntil = 0;
    if (warm.status().on) enqueue(() => warm.stop()).catch(() => {});
  }, idleMs());
  if (idleTimer.unref) idleTimer.unref(); // ไม่ให้ตัวจับเวลาค้าง process ไว้ตอนปิด API
}

// เรียกในคิว ก่อนสร้าง PDF: เปิด Excel ค้างไว้ถ้ายังไม่เปิด
async function ensureWarm(name) {
  if (warmMode() !== 'auto' || name !== 'excel') return;
  if (warm.status().on) return;
  if (Date.now() - lastWarmFail < RETRY_AFTER_FAIL_MS) return;
  try {
    await warm.start({ template: TEMPLATE });
  } catch (err) {
    lastWarmFail = Date.now();
    console.warn(new Date().toISOString(), 'เปิด Excel ค้างไว้ไม่สำเร็จ — สร้าง PDF แบบเดิมแทน:', err.message);
  }
}

// ---------- คิว PDF (ให้หน้าจอบอกผู้ใช้ว่ารอคิวที่เท่าไร) ----------
// ทุกงานมี ticket (หน้าจอสุ่มส่งมา) · ลำดับในคิว = ลำดับที่ส่งเข้ามา · ตัวแรกคือกำลังสร้าง
const pdfQueue = [];                 // [{ ticket, user, client, report, queuedAt, startedAt, phase }]
// จำกัดคิว: ไม่ให้คนเดียวสั่งงานท่วมจนคนอื่นสร้าง PDF ไม่ได้ (Excel ทำทีละงาน ~2–3 วินาที)
const QUEUE_MAX = () => Number(process.env.PLANCOST_QUEUE_MAX) || 20;          // ทั้งระบบ
const QUEUE_PER_CLIENT = () => Number(process.env.PLANCOST_QUEUE_PER_CLIENT) || 3; // ต่อผู้ใช้/เครื่อง (เครื่องกลางไม่จำกัด)
const busy = (message) => Object.assign(new Error(message), { busy: true });
const recentMs = [];                 // เวลาที่ใช้จริงของงานล่าสุด (ไว้ประมาณเวลารอ)
const avgMs = () => (recentMs.length ? recentMs.reduce((a, b) => a + b, 0) / recentMs.length : (warm.status().on ? 2000 : 7000));

function queueStatus(ticket) {
  const i = pdfQueue.findIndex((q) => q.ticket === ticket);
  const avg = avgMs();
  const base = { length: pdfQueue.length, avgMs: Math.round(avg) };
  if (i < 0) return { ...base, found: false };
  const me = pdfQueue[i];
  const head = pdfQueue[0];
  // เวลาที่เหลือของงานที่กำลังสร้าง + งานที่รอก่อนหน้า
  const headLeft = head && head.startedAt ? Math.max(500, avg - (Date.now() - head.startedAt)) : avg;
  const waitMs = i === 0 ? 0 : headLeft + (i - 1) * avg;
  return { ...base, found: true, position: i, ahead: i, phase: me.phase, waitMs: Math.round(waitMs), etaMs: Math.round(waitMs + (i === 0 ? Math.max(0, avg - (Date.now() - (me.startedAt || Date.now()))) : avg)) };
}

async function render(payload, { ticket, user, client } = {}) {
  const job = buildJob(payload); // ตรวจค่านอกคิว: คำขอที่ผิดไม่ต้องรอคิว Excel
  const name = engineName();
  if (name === 'none') throw Object.assign(new Error('ต้องรันบน Windows ที่ติดตั้ง Microsoft Excel'), { unavailable: true });
  if (pdfQueue.length >= QUEUE_MAX()) throw busy(`คิวสร้าง PDF เต็ม (${QUEUE_MAX()} งาน) รอสักครู่แล้วลองใหม่`);
  if (client && pdfQueue.filter((q) => q.client === client).length >= QUEUE_PER_CLIENT()) {
    throw busy(`มีงาน PDF ของคุณรอในคิวอยู่แล้ว ${QUEUE_PER_CLIENT()} งาน รอให้เสร็จก่อนแล้วลองใหม่`);
  }
  const engine = name === 'fake' ? fakeEngine : excelEngine;
  const entry = { ticket: ticket || crypto.randomUUID(), user: user || '', client: client || '', report: job.report.title, queuedAt: Date.now(), startedAt: 0, phase: 'waiting' };
  pdfQueue.push(entry);
  return enqueue(async () => {
    entry.startedAt = Date.now();
    entry.phase = name === 'excel' && warmMode() === 'auto' && !warm.status().on ? 'starting' : 'rendering';
    await ensureWarm(name);
    entry.phase = 'rendering';
    try { return await engine(job); } finally {
      recentMs.push(Date.now() - entry.startedAt); if (recentMs.length > 5) recentMs.shift();
      if (warmMode() === 'auto' && name === 'excel') armIdle();
    }
  }).then((r) => ({ ...r, report: job.report })).finally(() => {
    const i = pdfQueue.indexOf(entry);
    if (i >= 0) pdfQueue.splice(i, 1);
  });
}

function excelStatus() {
  const st = warm.status();
  return { engine: engineName(), queue: pdfQueue.length, mode: warmMode(), idleMin: Math.round(idleMs() / 60000), idleUntil: idleUntil && st.on ? new Date(idleUntil).toISOString() : null, ...st };
}
// เปิด/ปิดเอง (เฉพาะจากเครื่องกลาง — ดู routes/plancost.js) ผ่านคิวเดียวกับงาน PDF: ปิดระหว่างสร้าง PDF จะรอให้งานนั้นเสร็จก่อน
function setExcelOn(on) {
  const name = engineName();
  if (name === 'none') return Promise.reject(Object.assign(new Error('ต้องรันบน Windows ที่ติดตั้ง Microsoft Excel'), { unavailable: true }));
  if (on && warm.status().on) return Promise.resolve(excelStatus()); // เปิดอยู่แล้ว ไม่ต้องรอคิว
  return enqueue(async () => {
    if (on) { const r = await warm.start({ template: TEMPLATE, fakeMode: name === 'fake' }); if (warmMode() === 'auto') armIdle(); return r; }
    clearTimeout(idleTimer); idleTimer = null; idleUntil = 0;
    return warm.stop();
  }).then(excelStatus);
}

module.exports = { render, queueStatus, excelStatus, setExcelOn, buildJob, InputError, REPORTS, CHECKS, spec, TEMPLATE, EXTRA_SELECT_OPTIONS, EXTRA_RADIO_OPTIONS, trimWrites, sameAsTemplate };
