// routes/tdata.js — API ของตาราง T-Data
// รายชื่อคอลัมน์อยู่ใน tdata.fields.js (เพิ่ม/ลบคอลัมน์ให้แก้ที่ไฟล์นั้น)

const express = require('express');
const { query, insertAndGetId, queueWrite } = require('../db');
const { col, readBody, buildInsert, buildUpdate, buildWhere, LONG_MAX } = require('../helpers');
const { TABLE, ID_FIELD, FIELDS, UNIQUE_FIELDS, LIST_FIELDS, LIST_ORDER } = require('./tdata.fields');
const SEARCH_FIELDS = ['เลขที่ต้นทุน', 'โครงการ', 'ชื่อลูกค้า1'];

const router = express.Router();

const DIGITS = /^\d+$/;
const LIMIT_DEFAULT = 100;
const LIMIT_MAX = 5000;

// id ต้องเป็นเลขจำนวนเต็มบวก (หรือ 0) ไม่เกินขอบเขต Long Integer ของ Access
function getId(req, res) {
  const raw = req.params.id;
  const id = DIGITS.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(id) || id > LONG_MAX) {
    res.status(400).json({ error: 'id ต้องเป็นตัวเลขจำนวนเต็ม' });
    return null;
  }
  return id;
}

// ส่ง error กลับเมื่อข้อมูลไม่ถูกต้อง
function badRequest(res, errors, unknown) {
  if (Object.keys(errors).length || unknown.length) {
    res.status(400).json({ error: 'ข้อมูลไม่ถูกต้อง', errors, ไม่รู้จักfield: unknown });
    return true;
  }
  return false;
}

// รายการ (เฉพาะคอลัมน์ใน LIST_FIELDS) → GET /api/t-data?limit=100
router.get('/', async (req, res) => {
  // ไม่ส่ง limit = 100 แถว, ส่งมาต้องเป็นจำนวนเต็ม 1–5000
  const raw = req.query.limit;
  const limit = raw === undefined ? LIMIT_DEFAULT : DIGITS.test(raw) ? Number(raw) : NaN;
  if (!(limit >= 1 && limit <= LIMIT_MAX)) {
    return res.status(400).json({ error: `limit ต้องเป็นจำนวนเต็ม 1 ถึง ${LIMIT_MAX}` });
  }
  // ค้นหาด้วยเลขที่ต้นทุน: ?q=C-001 (มีคำนี้อยู่ตรงไหนก็ได้ ไม่สนตัวพิมพ์ใหญ่เล็ก) เรียงจากแถวล่าสุด
  const q = req.query.q;
  if (q !== undefined) {
    if (typeof q !== 'string' || !q.trim() || q.length > 50) {
      return res.status(400).json({ error: 'q ต้องเป็นข้อความ 1–50 ตัวอักษร' });
    }
    // % _ [ ในคำค้นต้องเป็นตัวอักษรธรรมดา ไม่ใช่ wildcard ของ LIKE
    const pattern = `%${q.trim().replace(/[[%_]/g, '[$&]')}%`;
    const sql = `SELECT TOP ${limit} ${LIST_FIELDS.map(col).join(', ')} FROM ${TABLE} WHERE ${col(UNIQUE_FIELDS[0])} LIKE ? ORDER BY ${col(ID_FIELD)} DESC`;
    return res.json(await query(sql, [pattern]));
  }
  // ค้นหาหลายคอลัมน์ (เลขที่ต้นทุน, โครงการ, ชื่อลูกค้า) สำหรับหน้ารายการของโปรแกรม: ?search=คำค้น
  const search = req.query.search;
  if (search !== undefined) {
    if (typeof search !== 'string' || !search.trim() || search.length > 50) {
      return res.status(400).json({ error: 'search ต้องเป็นข้อความ 1–50 ตัวอักษร' });
    }
    const pattern = `%${search.trim().replace(/[[%_]/g, '[$&]')}%`;
    const where = SEARCH_FIELDS.map((f) => `${col(f)} LIKE ?`).join(' OR ');
    const sql = `SELECT TOP ${limit} ${LIST_FIELDS.map(col).join(', ')} FROM ${TABLE} WHERE ${where} ORDER BY ${col(ID_FIELD)} DESC`;
    return res.json(await query(sql, SEARCH_FIELDS.map(() => pattern)));
  }
  // รายการล่าสุดก่อน: ?recent=1   (&hasno=1 = เฉพาะแถวที่มีเลขที่ต้นทุน ไม่เอาแถวว่าง)
  if (req.query.recent === '1') {
    const where = req.query.hasno === '1' ? ` WHERE Len(Trim(${col(UNIQUE_FIELDS[0])} & '')) > 0` : '';
    const sql = `SELECT TOP ${limit} ${LIST_FIELDS.map(col).join(', ')} FROM ${TABLE}${where} ORDER BY ${col(ID_FIELD)} DESC`;
    return res.json(await query(sql));
  }
  // ต้องมี ID ต่อท้าย ORDER BY เพราะ Access คืนทุกแถวที่ค่าเสมอกันเกินจำนวน TOP
  const sql = `SELECT TOP ${limit} ${LIST_FIELDS.map(col).join(', ')} FROM ${TABLE} ORDER BY ${col(LIST_ORDER)}, ${col(ID_FIELD)}`;
  res.json(await query(sql));
});

// รายการเดียว (ทุกคอลัมน์) → GET /api/t-data/5
router.get('/:id', async (req, res) => {
  const id = getId(req, res);
  if (id === null) return;

  const rows = await query(`SELECT * FROM ${TABLE} WHERE ${col(ID_FIELD)} = ?`, [id]);
  if (!rows.length) return res.status(404).json({ error: 'ไม่พบข้อมูล' });
  res.json(rows[0]);
});

// เพิ่ม → POST /api/t-data
router.post('/', async (req, res) => {
  const { data, errors, unknown } = readBody(FIELDS, req.body);
  if (badRequest(res, errors, unknown)) return;

  // เช็กข้อมูลซ้ำและบันทึกในคิวเดียวกัน ไม่มีคำขออื่นแทรกกลางได้
  const result = await queueWrite(async () => {
    const { where, params } = buildWhere(data, UNIQUE_FIELDS);
    const dup = await query(`SELECT TOP 1 ${col(ID_FIELD)} FROM ${TABLE} WHERE ${where}`, params);
    if (dup.length) return { duplicateId: dup[0][ID_FIELD] };

    const ins = buildInsert(TABLE, data);
    return { id: await insertAndGetId(ins.sql, ins.params) };
  });

  if (result.duplicateId !== undefined) {
    return res.status(409).json({ error: 'มีข้อมูลนี้อยู่แล้ว', id: result.duplicateId });
  }
  const { id } = result;
  res.status(201).json({ id });
});

// แก้ไข (ส่งมาเฉพาะ field ที่จะแก้) → PUT /api/t-data/5
router.put('/:id', async (req, res) => {
  const id = getId(req, res);
  if (id === null) return;

  const { data, errors, unknown } = readBody(FIELDS, req.body, true);
  if (badRequest(res, errors, unknown)) return;
  if (!Object.keys(data).length) return res.status(400).json({ error: 'ไม่มีข้อมูลให้แก้ไข' });

  const result = await queueWrite(async () => {
    // ถ้าแก้คอลัมน์ที่ใช้เช็กซ้ำ ต้องไม่ไปซ้ำกับรายการอื่น
    if (UNIQUE_FIELDS.some((f) => f in data)) {
      const current = await query(`SELECT * FROM ${TABLE} WHERE ${col(ID_FIELD)} = ?`, [id]);
      if (!current.length) return { notFound: true };
      const merged = { ...current[0], ...data };
      const { where, params } = buildWhere(merged, UNIQUE_FIELDS);
      const dup = await query(
        `SELECT TOP 1 ${col(ID_FIELD)} FROM ${TABLE} WHERE ${where} AND ${col(ID_FIELD)} <> ?`,
        [...params, id]
      );
      if (dup.length) return { duplicateId: dup[0][ID_FIELD] };
    }

    const upd = buildUpdate(TABLE, ID_FIELD, id, data);
    const r = await query(upd.sql, upd.params);
    return r.count === 0 ? { notFound: true } : {};
  });

  if (result.notFound) return res.status(404).json({ error: 'ไม่พบข้อมูล' });
  if (result.duplicateId !== undefined) {
    return res.status(409).json({ error: 'มีข้อมูลนี้อยู่แล้ว', id: result.duplicateId });
  }
  res.json({ updated: id });
});

module.exports = router;
