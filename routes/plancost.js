// routes/plancost.js — API ของฟอร์ม PlanCost (ใบสอบถามต้นทุน / ใบสอบถามการผลิต)
//
//   GET  /api/plancost/spec   โครงหน้าฟอร์ม (ช่องกรอก ตัวเลือก ตำแหน่ง) สร้างจากไฟล์ Excel
//   POST /api/plancost/pdf    สร้าง PDF ด้วย Excel ตัวจริง
//        body: { report: 'cost' | 'production', inputs: {...}, controls: {...}, force?: true }
//        200 = ไฟล์ PDF, 400 = ค่าผิด, 422 = Excel ตรวจแล้วข้อมูลไม่ครบ (ชีต Check Err), 501 = เครื่องนี้ไม่มี Excel
//   GET  /api/plancost/queue  คิวสร้าง PDF ของคำขอนี้ (?ticket= เดียวกับ header X-PDF-Ticket ตอนสั่งสร้าง)
//   GET  /api/plancost/excel  สถานะ Excel ที่เปิดค้างไว้ { on, state: off|starting|ready|preparing|busy|stopping, ... }
//   POST /api/plancost/excel  เปิด/ปิด Excel ค้างไว้เอง (เฉพาะเครื่องกลาง; ปกติเปิด/ปิดอัตโนมัติ)  body: { on: true | false }

const express = require('express');
const engine = require('../excel/engine');
const { PLACEHOLDERS } = require('../public/plancost.mapping');
const { clientIp } = require('../auth');

// ใครเป็นเจ้าของงานในคิว PDF (ไว้จำกัดจำนวนงานต่อคน) — ผู้ใช้รายคนนับตามชื่อ, รหัสกลางนับตามเครื่อง, เครื่องกลางไม่จำกัด
function queueClient(req) {
  if (!req.user || req.user.kind === 'local') return '';
  return req.user.kind === 'user' ? `u:${req.user.name}` : `ip:${clientIp(req)}`;
}

const router = express.Router();

router.get('/spec', (req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.json(engine.spec);
});

router.get('/excel', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(engine.excelStatus());
});

router.post('/excel', async (req, res) => {
  // Excel ใช้ร่วมกันทุกคน (เปิด/ปิดเองอัตโนมัติ) — สั่งเองได้เฉพาะที่เครื่องกลาง ไม่ให้เครื่องอื่นปิดทับคนที่ใช้อยู่
  if (!req.user || req.user.kind !== 'local') return res.status(403).json({ error: 'เปิด/ปิด Excel สั่งได้เฉพาะที่เครื่องกลาง (ปกติระบบเปิด/ปิดเองอัตโนมัติ)' });
  const on = req.body && req.body.on;
  if (typeof on !== 'boolean') return res.status(400).json({ error: 'ข้อมูลไม่ถูกต้อง', errors: { on: 'ต้องเป็น true หรือ false' } });
  try {
    res.json(await engine.setExcelOn(on));
  } catch (err) {
    if (err.unavailable) return res.status(501).json({ error: err.message });
    console.error(new Date().toISOString(), 'เปิด Excel ค้างไว้ไม่สำเร็จ:', err.message);
    const detail = String(err.message || '').replace(/[A-Za-z]:\\[^\s'"]*/g, '<file>').slice(0, 300);
    res.status(500).json({ error: 'เปิด Excel ไม่สำเร็จ', detail, ...engine.excelStatus() });
  }
});

// ticket ที่หน้าจอส่งมากับคำขอสร้าง PDF (header X-PDF-Ticket) ไว้ถามว่ารอคิวที่เท่าไร
const TICKET_RE = /^[A-Za-z0-9_-]{8,64}$/;

// GET /api/plancost/queue?ticket=...  → { position: 0 = กำลังสร้าง, ahead, waitMs, etaMs, length, phase }
router.get('/queue', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const t = String(req.query.ticket || '');
  if (!TICKET_RE.test(t)) return res.json(engine.queueStatus(''));
  res.json(engine.queueStatus(t));
});

router.post('/pdf', async (req, res) => {
  let result;
  const ticket = TICKET_RE.test(String(req.get('X-PDF-Ticket') || '')) ? req.get('X-PDF-Ticket') : undefined;
  try {
    result = await engine.render(req.body, { ticket, user: req.user ? req.user.name : '', client: queueClient(req) });
  } catch (err) {
    if (err.busy) { res.set('Retry-After', '10'); return res.status(429).json({ error: err.message }); }
    if (err instanceof engine.InputError) return res.status(400).json({ error: 'ข้อมูลไม่ถูกต้อง', errors: err.errors });
    if (err.unavailable) return res.status(501).json({ error: err.message });
    if (err.timeout) return res.status(504).json({ error: err.message });
    console.error(new Date().toISOString(), 'สร้าง PDF ไม่สำเร็จ:', err.message);
    // ส่งข้อความจาก Excel กลับไปด้วย (ตัด path ของไฟล์ออก) จะได้รู้สาเหตุจากหน้าเว็บ
    const detail = String(err.message || '').replace(/[A-Za-z]:\\[^\s'"]*/g, '<file>').slice(0, 300);
    return res.status(500).json({ error: 'สร้าง PDF ไม่สำเร็จ', detail });
  }

  if (!result.ok) {
    return res.status(422).json({ error: 'ข้อมูลยังไม่ครบตามที่ Excel ตรวจ (กดพิมพ์ต่อได้ด้วย force)', checks: result.errors });
  }

  let no = String((req.body.inputs && req.body.inputs.N2) || '').replace(/[\\/:*?"<>|\r\n]/g, '').trim();
  if (PLACEHOLDERS.has(no)) no = ''; // ยังเป็นข้อความตัวอย่าง "กรอกข้อมูล" → ไม่ใส่ในชื่อไฟล์
  const name = `${result.report.title}${no ? ' ' + no : ''}.pdf`;
  res.set('Content-Type', 'application/pdf');
  res.set('Content-Disposition', `inline; filename="report.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`);
  if (result.warnings && result.warnings.length) {
    res.set('X-PlanCost-Warnings', encodeURIComponent(JSON.stringify(result.warnings.map((w) => w.title))));
  }
  res.send(result.pdf);
});

module.exports = router;
