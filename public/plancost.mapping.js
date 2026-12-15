// plancost.mapping.js — จับคู่ช่องในฟอร์ม PlanCost (เซลล์บนชีต "หน้าแรก") กับคอลัมน์ในตาราง T-Data
//
// ใช้ได้ทั้งในเบราว์เซอร์ (window.PlanCostMapping) และใน Node (require) — เทสต์ใช้ไฟล์เดียวกับหน้าเว็บ
// ช่องที่ไม่มีในรายการนี้ ใช้ตอนพิมพ์ PDF อย่างเดียว ไม่บันทึกลง Access
// ถ้าต้องการบันทึกช่องเพิ่ม: เพิ่มบรรทัดใน FIELDS (input = เซลล์บนหน้าแรก, column = ชื่อคอลัมน์ใน T-Data)

(function (root) {
  const FIELDS = [
    // ---- หัวเอกสาร / SELLER ----
    { input: 'N2', column: 'เลขที่ต้นทุน' },
    { input: 'O5', column: 'แก้ไขครั้งที่', type: 'integer' },
    { input: 'E8', column: 'ชื่อผู้ขอราคา' },
    { input: 'K8', column: 'ชื่อลูกค้า1' },
    { input: 'F10', column: 'ชื่อผู้ใช้1' },
    { input: 'K10', column: 'โครงการ' },
    { input: 'K11', column: 'WDATE-Cost', type: 'date' }, // ต้องการข้อมูลต้นทุนและแจ้งผลภายในวันที่ (WDATE = วันที่ต้องการ)
    // ---- TECHNICAL DATA ----
    { input: 'D21', column: 'KVA' },
    { input: 'E21', column: 'PH' },
    { input: 'F21', type: 'hz', choices: ['50', '60'] }, // เลือก 50 → ติ๊ก Hz50, เลือก 60 → ติ๊ก Hz60
    { input: 'G21', column: 'TAPPING' },
    { input: 'K21', column: 'PRI-VOLT' },
    { input: 'N21', column: 'SEC-VOLT' },
    { input: 'E25', column: 'VECTOR' },
    { input: 'K25', column: 'OHTER-1' }, // หมายเหตุ (ชนิดตัวนำ)
    // ---- GUARANTEED ----
    { input: 'D33', column: 'CORE-LOSS1' },
    { input: 'F33', column: 'LOAD-LOSS1' },
    { input: 'J33', column: 'IZ' },
    { input: 'M33', column: 'AT' },
    { input: 'N33', column: 'TEMP2', max: 25 }, // TEMP RISE OIL
    { input: 'O33', column: 'TEMP3', max: 25 }, // TEMP RISE WIND.
    // ---- ETC ----
    // ---- TEST ----
    { input: 'N75', column: 'OTHER02', max: 25 }, // 1. ROUTINE TEST อื่นๆ ระบุ
    { input: 'K79', column: 'CHOPPED-TEST2', max: 25 }, // 2. TYPE TEST CHOPPED WAVE HV
    { input: 'M79', column: 'CHOPPED-TEST3', max: 25 }, // 2. TYPE TEST CHOPPED WAVE LV
    { input: 'J91', column: 'IMP-TEST', type: 'integer' }, // 11. LEAK TEST CUSTOMER SPECIFY (kPa)
    { input: 'O91', column: 'OilTemp-TEST', type: 'integer' }, // 12. ทดสอบ Pressure ถังเปล่า (kPa)
    { input: 'E92', column: 'OTHER22', max: 200 }, // 13. อื่นๆ บรรทัดแรก
    { input: 'E93', column: 'Other33', max: 200 }, // 13. อื่นๆ บรรทัดสอง
    { input: 'F123', column: 'จำนวนที่ต้องการ1', type: 'number' },
  ];

  // ---- ตัวเลือก (dropdown ในฟอร์ม) → คอลัมน์ใน T-Data ----
  // bools: เลือกตัวที่ n → คอลัมน์นั้นเป็น Yes ตัวอื่นเป็น No (ฟอร์ม Access เป็นช่องติ๊ก)
  // column + options: เก็บข้อความของตัวเลือกที่เลือก ("-" = ไม่ระบุ → ว่าง)
  const CONTROLS = [
    { link: 'Setup!J24', label: 'ตำแหน่ง Tap', bools: { 1: 'HV-SIDE', 2: 'LV-SIDE' } },
    // ชนิดตัวนำ: ทองแดง → ชนิดตัวนำ1, อลูมิเนียม → ชนิดตัวนำ2, อื่นๆ (ตัวเลือกที่ 3 เพิ่มในโปรแกรม) → ชนิดตัวนำ3
    { link: 'Setup!K34', label: 'ชนิดตัวนำ', bools: { 1: 'ชนิดตัวนำ1', 2: 'ชนิดตัวนำ2', 3: 'ชนิดตัวนำ3' }, extraOptions: ['อื่นๆ'] },
    // มาตรฐาน Loss (ปุ่มเลือก): IEC → LOSS-STD, TIS → LOSS-STDEXE, พิเศษ → LOSS-SPC1
    // เลขของปุ่มตามไฟล์ Excel: 1 = IEC, 2 = พิเศษ, 3 = TIS
    { link: 'Setup!F46', label: 'มาตรฐาน Loss', bools: { 1: 'LOSS-STD', 3: 'LOSS-STDEXE', 2: 'LOSS-SPC1' } },
    // 1. ROUTINE TEST: IEC → IEC60076, ANSI/IEEE → IEEE, อื่นๆ → OTHER01, มอก.384 → มอก
    // มอก.384 ไม่มีใน Excel: เพิ่มเป็นปุ่มที่ 4 ใต้ IEC STANDARD (แถว 76 ที่ว่างอยู่) — ตอนพิมพ์ engine เขียน "มอก.384" ลงช่องที่ใบรายงานดึงไปแสดง
    { link: 'Setup!E124', label: 'ROUTINE TEST', bools: { 1: 'IEC60076', 2: 'IEEE', 3: 'OTHER01', 4: 'มอก' },
      extraRadios: [{ value: 4, label: 'มอก.384', x: 349, y: 1318, w: 19, h: 23 }] },
    // 11. LEAK TEST: EKARAT STANDARD → LVTemp-TEST, CUSTOMER SPECIFY → HVTemp-TEST
    { link: 'Setup!S129', label: 'LEAK TEST', bools: { 1: 'LVTemp-TEST', 2: 'HVTemp-TEST' } },
    // 4. PARTIAL DISCHARGE ภายใน / ภายนอก — บันทึกเฉพาะตอนติ๊ก PARTIAL DISCHARGE (ไม่ติ๊ก = ไม่แตะ Remark-WO)
    { link: 'Table01!B41', label: 'PARTIAL DISCHARGE ภายใน/ภายนอก', column: 'Remark-WO', options: ['ภายใน', 'ภายนอก'], when: 'Setup!F137' },
    { link: 'Setup!E34', label: 'TYPE OF TRANSFORMER', column: 'TYPE', options: ["CONSERVATOR", "N2 GAS SEALED", "HERMETICALLY SEALED", "PAD MOUNTED", "DRY TYPE ( CLASS H )", "CAST RESIN", "-"] },
    { link: 'Setup!R34', label: 'LOADING TYPE', column: 'LOADING TYPE', options: ["MOTOR STARTER", "INDUCED FURNACE", "ARC FURNACE", "NONSINUSOIDAL", "CONVENTIONAL LOAD", "TRANSMISSION SYSTEM", "อื่นๆ"] },
  ];


  // ---- ช่องที่มีเฉพาะในโปรแกรม (ไม่มีในใบ Excel จึงไม่ขึ้นใน PDF) ----
  // x, y, w, h = ตำแหน่งบนแผ่นฟอร์ม (px เดียวกับชีต)
  const EXTRAS = [
    // วันที่รับ: หน้าช่องเลขที่ (แถบหัวสีเทา แถว 2) — ฟอร์มใหม่ใส่วันที่วันนี้ให้
    { id: 'xADATE', column: 'ADATE-Cost', type: 'date', label: 'วันที่รับ', x: 640, y: 19, w: 132, h: 24, today: true },
  ];

  // ---- ปุ่มเลือก + ช่อง "อื่นๆ ระบุ" → ข้อความคอลัมน์เดียว ----
  // values: ปุ่มที่ n → เก็บข้อความนี้ / other: ปุ่ม "อื่นๆ" → เก็บข้อความที่พิมพ์ในช่อง input
  const TEXT_CHOICES = [
    // TOLERANCE ของ Loss: 1 = ตาม IEC STANDARD, 2 = + 0%, 3 = อื่นๆ (F37)
    { link: 'Setup!E53', label: 'TOLERANCE ของ Loss', column: 'TOL4', max: 25, values: { 1: 'IEC 60076-1', 2: '+ 0%' }, other: { value: 3, input: 'F37' } },
    // TOLERANCE ของ % Z: 1 = ตาม IEC STANDARD, 2 = อื่นๆ (K37)
    { link: 'Setup!I53', label: 'TOLERANCE ของ % Z', column: 'TOL7', max: 25, values: { 1: 'IEC 60076-1' }, other: { value: 2, input: 'K37' } },
    // 10. Uncertainty: Yes / No
    { link: 'Setup!H157', label: 'Uncertainty', column: 'LVTemp-CAL', max: 25, values: { 1: 'Yes', 2: 'No' } },
  ];

  // ---- ช่องติ๊กในหมวด TEST → คอลัมน์ข้อความ: ติ๊ก = TEST_ON, ไม่ติ๊ก = ว่าง ----
  const TEST_ON = 'ทดสอบ';
  const CHECK_TEXT = [
    { link: 'Setup!F137', label: '4. PARTIAL DISCHARGE', column: 'HVTemp-Gua' },
    { link: 'Setup!E134', label: '5. POWER FACTOR', column: 'LVTemp-Gua' },
    { link: 'Setup!F141', label: '6. SOUND LEVEL TEST', column: 'NL-CAL' },
    { link: 'Setup!F149', label: '7. VIBRATION', column: 'IMP-CAL' },
    { link: 'Setup!F153', label: '8. POLARIZATION INDEX TEST', column: 'OilTemp-CAL' },
  ];

  // ---- 2 ช่องในฟอร์ม → คอลัมน์เดียว (ค่าต้องตรงกัน ฟอร์มพิมพ์ช่องหนึ่งแล้วอีกช่องตามให้) ----
  // IMPULSE FULL WAVE HV/LV มีทั้งในหมวด 3 GUARANTEED (N37/O37) และหมวด 6 TYPE TEST (K77/M77)
  const SHARED = [
    { column: 'IMPULSE2', max: 25, inputs: ['N37', 'K77'], label: 'IMPULSE : FULL WAVE HV' },
    { column: 'IMPULSE3', max: 25, inputs: ['O37', 'M77'], label: 'IMPULSE : FULL WAVE LV' },
  ];

  // ---- ช่องติ๊ก → ช่องติ๊ก (Yes/No) ----
  // 3. OIL TEST (ตำแหน่งในไฟล์ Excel จากซ้ายไปขวา: E129 DGA, E130 BDV, E131 WATER CONTENT, E132 POWER FACTOR)
  const CHECK_BOOL = [
    { link: 'Setup!E129', label: 'OIL TEST: DGA', column: 'NL-Gua' },
    { link: 'Setup!E130', label: 'OIL TEST: BREAK DOWN VOLTAGE', column: 'LL-Gua' },
    { link: 'Setup!E131', label: 'OIL TEST: WATER CONTENT', column: 'IMP-Gua' },
    { link: 'Setup!E132', label: 'OIL TEST: POWER FACTOR', column: 'OilTemp-Gua' },
    // 2. TYPE TEST
    { link: 'Setup!I124', label: 'TYPE TEST: IMPULSE FULL WAVE', column: 'IMPULSE1' },
    { link: 'Setup!I125', label: 'TYPE TEST: CHOPPED WAVE', column: 'CHOPPED-TEST1' },
    { link: 'Setup!F155', label: 'TYPE TEST: TEMP RISE (2 วัน)', column: 'TEMP1' },
  ];

  // ---- 5. สี ----
  // มาตรฐานเอกรัฐ: RAL7036 → ติ๊ก สีน้ำRAL7036, RAL7038 → ติ๊ก สีน้ำLIGHT, ตัวอื่น → ข้อความลง NL-TEST
  // ช่อง "อื่นๆ" (E70) → NL-TEST เช่นกัน: ถ้ามีทั้งคู่ เก็บเป็น "<สีมาตรฐาน> / <อื่นๆ>"
  // พิเศษ: ติ๊ก สีพิเศษ และต่อข้อความ ชนิดสี / เฉดสี / ความหนา ลง HVTemp-CAL (เลือก "-" = ใช้ข้อความที่พิมพ์ในช่องข้าง ๆ)
  const PAINT = {
    kind: 'Setup!J109', std: 'Setup!K109', STD_OPTIONS: ['Polyurethane /  RAL7036', 'Polyurethane /  RAL7038', 'สี โพลียูริเทน RAL 7042', 'Housing สีฝุ่น RAL7032'],
    stdBools: { 1: 'สีน้ำRAL7036', 2: 'สีน้ำLIGHT' }, stdText: 'NL-TEST', stdTextMax: 200, other: 'E70', special: 'สีพิเศษ', specialText: 'HVTemp-CAL', max: 50, SEP: ' / ',
    parts: [
      { link: 'Setup!J116', input: 'E68', label: 'ชนิดสี', options: ['สีน้ำ', 'สีน้ำมัน', 'สี Epoxy (indoor)', 'โพลียูริเทน', 'สีฝุ่น (Housing)', '-'] },
      { link: 'Setup!L116', input: 'J68', label: 'เฉดสี', options: ['RAL7038', 'RAL7032', 'RAL7036', 'RAL7042', 'MUNSELL 5Y7/1', '-'] },
      { link: 'Setup!N116', input: 'N68', label: 'ความหนา', options: ['80', '160', '200', '-'], suffix: ' ไมครอน' },
    ],
  };

  // ---- 9. การเข้าดูการทดสอบ → Test33 (ปุ่ม 2 ชุด: ไม่มี/มี และ เข้าโรงงาน/Video conference) ----
  const WITNESS = { has: 'Setup!U122', how: 'Setup!Z122', column: 'Test33', NO: 'ไม่มี', YES: 'มี', HOW: { 1: 'เข้าโรงงาน', 2: 'Video conference' } };

  // ข้อความตัวอย่างที่ Excel ใส่ไว้ในช่อง (ไม่ใช่ข้อมูลจริง) → ไม่บันทึก
  const PLACEHOLDERS = new Set(['กรอกข้อมูล', 'ป้อนข้อมูล', 'ระบุ', 'BRAN/Comment', 'Comment', 'เลขที่แบบ', '-']);

  const clean = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v).trim();
    return PLACEHOLDERS.has(s) ? '' : s;
  };

  // วันที่ในฟอร์มพิมพ์แบบ 15/10/68 (พ.ศ. 2 หลัก ตามตัวอย่างใน Excel), 15/10/2568, 15/10/2025 หรือ 2025-10-15
  function parseDate(text) {
    const s = clean(text).replace(/^'/, '');
    if (!s) return { value: null };
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    let d, mo, y;
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else {
      m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
      if (!m) return { error: 'วันที่ต้องเป็นแบบ 15/10/68 หรือ 15/10/2568' };
      d = +m[1]; mo = +m[2]; y = +m[3];
      if (y < 100) y += 2500;     // 68 → 2568
      if (y > 2400) y -= 543;      // พ.ศ. → ค.ศ.
    }
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return { error: 'ไม่มีวันที่นี้จริง' };
    const p = (n) => String(n).padStart(2, '0');
    return { value: `${y}-${p(mo)}-${p(d)}` };
  }

  function formatDate(v) {
    if (!v) return '';
    const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return '';
    return `${m[3]}/${m[2]}/${String(+m[1] + 543).slice(-2)}`; // แบบเดียวกับตัวอย่างใน Excel: 15/10/68
  }

  // ค่าในฟอร์ม → body สำหรับ POST/PUT /api/t-data (เฉพาะคอลัมน์ที่จับคู่ไว้)
  // ช่องที่ว่างหรือเป็นข้อความตัวอย่าง → ส่ง null (ล้างค่าในตาราง) ยกเว้นเลขที่ต้นทุน
  // controls ไม่ส่งมา = ไม่แตะคอลัมน์เหล่านั้น (ตัวเลือกที่โหลดมาแล้วไม่ตรงกับตัวเลือกใน Excel ก็ละไว้ ไม่เขียนทับ)
  function toRecord(inputs, controls, extras) {
    const body = {};
    const errors = {};
    for (const f of FIELDS) {
      const text = clean(inputs[f.input]);
      if (f.type === 'hz') {
        body.Hz50 = text === '50';
        body.Hz60 = text === '60';
        continue;
      }
      if (f.type === 'date') {
        const r = parseDate(text);
        if (r.error) errors[f.input] = r.error;
        else body[f.column] = r.value;
        continue;
      }
      if (f.type === 'integer' || f.type === 'number') {
        if (!text) { body[f.column] = null; continue; }
        const n = Number(text.replace(/,/g, ''));
        if (!Number.isFinite(n) || (f.type === 'integer' && !Number.isInteger(n))) errors[f.input] = 'ต้องเป็นตัวเลข';
        else body[f.column] = n;
        continue;
      }
      if (f.max && text.length > f.max) { errors[f.input] = `ยาวเกิน ${f.max} ตัวอักษร`; continue; }
      body[f.column] = text || null;
    }
    for (const x of EXTRAS) {
      if (!extras || !(x.id in extras)) continue;
      if (x.type === 'date') {
        const r = parseDate(extras[x.id]);
        if (r.error) errors[x.id] = r.error;
        else body[x.column] = r.value;
      }
    }
    for (const s of SHARED) {
      const vals = s.inputs.map((id) => clean(inputs[id]));
      const filled = [...new Set(vals.filter(Boolean))];
      if (filled.length > 1) { errors[s.inputs[1]] = `ต้องตรงกับช่อง ${s.inputs[0]} (${s.label} ใช้คอลัมน์ ${s.column} เดียวกัน)`; continue; }
      const v = filled[0] || '';
      if (v.length > s.max) { errors[s.inputs[vals.indexOf(v)]] = `ยาวเกิน ${s.max} ตัวอักษร`; continue; }
      if (s.inputs.some((id) => id in inputs)) body[s.column] = v || null;
    }
    for (const c of TEXT_CHOICES) {
      if (!controls || !(c.link in controls)) continue;
      const v = Number(controls[c.link]);
      if (c.values[v] !== undefined) { body[c.column] = c.values[v]; continue; }
      if (c.other && v === c.other.value) {
        const text = clean(inputs[c.other.input]);
        if (text.length > c.max) { errors[c.other.input] = `ยาวเกิน ${c.max} ตัวอักษร`; continue; }
        body[c.column] = text || null;
      }
    }
    for (const c of CONTROLS) {
      if (!controls || !(c.link in controls)) continue;
      if (c.when && controls[c.when] !== true) continue;
      const v = Number(controls[c.link]);
      if (c.bools) {
        for (const [n, col] of Object.entries(c.bools)) body[col] = v === Number(n);
      } else {
        const text = c.options[v - 1];
        body[c.column] = text === undefined || clean(text) === '' ? null : text;
      }
    }
    for (const c of CHECK_BOOL) {
      if (!controls || !(c.link in controls)) continue;
      body[c.column] = controls[c.link] === true;
    }
    for (const c of CHECK_TEXT) {
      if (!controls || !(c.link in controls)) continue;
      body[c.column] = controls[c.link] === true ? TEST_ON : null;
    }
    if (controls && PAINT.kind in controls) {
      const kind = Number(controls[PAINT.kind]);
      const std = Number(controls[PAINT.std] || 0);
      for (const [n, col] of Object.entries(PAINT.stdBools)) body[col] = kind === 1 && std === Number(n);
      body[PAINT.special] = kind === 2;
      const stdPart = kind === 1 && !PAINT.stdBools[std] && PAINT.STD_OPTIONS[std - 1] ? PAINT.STD_OPTIONS[std - 1] : '';
      const nl = [stdPart, clean(inputs[PAINT.other])].filter(Boolean).join(PAINT.SEP);
      if (nl.length > PAINT.stdTextMax) errors[PAINT.other] = `ยาวเกิน ${PAINT.stdTextMax} ตัวอักษร`;
      else body[PAINT.stdText] = nl || null;
      body[PAINT.specialText] = null;
      if (kind === 2) {
        const parts = [];
        for (const p of PAINT.parts) {
          const opt = p.options[Number(controls[p.link] || 0) - 1];
          const text = opt && opt !== '-' ? opt : clean(inputs[p.input]);
          if (text) parts.push(text + (p.suffix && !text.endsWith(p.suffix.trim()) ? p.suffix : ''));
        }
        const joined = parts.join(PAINT.SEP);
        if (joined.length > PAINT.max) errors[PAINT.parts[0].input] = `สีพิเศษรวมกันยาวเกิน ${PAINT.max} ตัวอักษร (${joined.length})`;
        else body[PAINT.specialText] = joined || null;
      }
    }
    if (controls && (WITNESS.has in controls || WITNESS.how in controls)) {
      const has = Number(controls[WITNESS.has]);
      const how = WITNESS.HOW[Number(controls[WITNESS.how])];
      body[WITNESS.column] = has === 1 ? WITNESS.NO : how || (has === 2 ? WITNESS.YES : null);
    }
    if (!body['เลขที่ต้นทุน']) errors.N2 = 'ต้องกรอกเลขที่ก่อนบันทึก';
    return { body, errors };
  }

  // แถวจาก GET /api/t-data/:id → ค่าในฟอร์ม
  function fromRecord(row) {
    const inputs = {};
    for (const f of FIELDS) {
      if (f.type === 'hz') {
        const yes = (v) => v === true || v === 1 || v === -1 || v === '1';
        inputs[f.input] = yes(row.Hz60) && !yes(row.Hz50) ? '60' : yes(row.Hz50) ? '50' : '';
        continue;
      }
      const v = row[f.column];
      if (f.type === 'date') inputs[f.input] = formatDate(v);
      else inputs[f.input] = v === null || v === undefined ? '' : String(v);
    }
    for (const s of SHARED) {
      const v = row[s.column] === null || row[s.column] === undefined ? '' : String(row[s.column]);
      for (const id of s.inputs) inputs[id] = v;
    }
    // สีพิเศษ: ส่วนที่ไม่ตรงกับตัวเลือก → ใส่ข้อความในช่องระบุ (E68 / J68 / N68)
    {
      const yes = (v) => v === true || v === 1 || v === -1 || v === '1';
      const norm = (s) => String(s).replace(/\s+/g, '').toUpperCase();
      // NL-TEST = [สีมาตรฐาน RAL7042/Housing] / [อื่นๆ] → ส่วน "อื่นๆ" ไปที่ช่อง E70
      const nlText = row[PAINT.stdText] == null ? '' : String(row[PAINT.stdText]).trim();
      if (nlText) {
        const opt = PAINT.STD_OPTIONS.find((o) => norm(nlText) === norm(o) || norm(nlText).startsWith(norm(o + PAINT.SEP)));
        const rest = opt ? nlText.slice(nlText.indexOf(PAINT.SEP, opt.length - 2) + PAINT.SEP.length) : nlText;
        if (!opt || norm(nlText) !== norm(opt)) inputs[PAINT.other] = rest.trim();
      }
      if (yes(row[PAINT.special]) && row[PAINT.specialText] != null) {
        const pieces = String(row[PAINT.specialText]).split(PAINT.SEP).map((s) => s.trim());
        PAINT.parts.forEach((p, i) => {
          const raw = (pieces[i] || '').replace(p.suffix ? new RegExp(`${p.suffix.trim()}$`) : /$^/, '').trim();
          if (raw && !p.options.some((o) => o !== '-' && norm(o) === norm(raw))) inputs[p.input] = raw;
        });
      }
    }
    for (const c of TEXT_CHOICES) {
      const text = row[c.column] === null || row[c.column] === undefined ? '' : String(row[c.column]).trim();
      const norm = (s) => String(s).replace(/\s+/g, '').toUpperCase();
      if (text && !Object.values(c.values).some((t) => norm(t) === norm(text))) inputs[c.other.input] = text;
    }
    return inputs;
  }

  // แถวจาก Access → ค่าของ dropdown { values: { link: เลขตัวเลือก }, unmatched: [link] }
  // unmatched = ค่าใน Access ตรงกับตัวเลือกไม่ได้ (เช่น ติ๊กทั้ง HV และ LV, หรือข้อความที่ไม่มีในรายการ)
  function fromRecordControls(row) {
    const yes = (v) => v === true || v === 1 || v === -1 || v === '1';
    const values = {};
    const unmatched = [];
    for (const c of CONTROLS) {
      if (c.bools) {
        const on = Object.entries(c.bools).filter(([, col]) => yes(row[col])).map(([n]) => Number(n));
        if (on.length === 1) values[c.link] = on[0];
        else unmatched.push(c.link);
      } else {
        const text = row[c.column] === null || row[c.column] === undefined ? '' : String(row[c.column]).trim();
        if (!text) { unmatched.push(c.link); continue; }
        const i = c.options.findIndex((o) => o.trim().toUpperCase() === text.toUpperCase());
        if (i >= 0) values[c.link] = i + 1;
        else unmatched.push(c.link);
      }
    }
    // ปุ่ม + อื่นๆ: ข้อความตรงกับค่าของปุ่ม → เลือกปุ่มนั้น, ข้อความอื่น → เลือก "อื่นๆ" (ข้อความไปอยู่ในช่องระบุ ดู fromRecord)
    const norm = (s) => String(s).replace(/\s+/g, '').toUpperCase();
    for (const c of TEXT_CHOICES) {
      const text = row[c.column] === null || row[c.column] === undefined ? '' : String(row[c.column]).trim();
      if (!text) { unmatched.push(c.link); continue; }
      const hit = Object.entries(c.values).find(([, t]) => norm(t) === norm(text));
      if (hit) values[c.link] = Number(hit[0]);
      else if (c.other) values[c.link] = c.other.value;
      else unmatched.push(c.link);
    }
    for (const c of CHECK_BOOL) values[c.link] = yes(row[c.column]);
    {
      const stdText = row[PAINT.stdText] == null ? '' : String(row[PAINT.stdText]).trim();
      const stdOn = Object.entries(PAINT.stdBools).filter(([, col]) => yes(row[col])).map(([n]) => Number(n));
      const textIdx = PAINT.STD_OPTIONS.findIndex((o) => norm(stdText) === norm(o) || norm(stdText).startsWith(norm(o + PAINT.SEP)));
      if (yes(row[PAINT.special]) && !stdOn.length) {
        values[PAINT.kind] = 2;
        const pieces = (row[PAINT.specialText] == null ? '' : String(row[PAINT.specialText])).split(PAINT.SEP).map((s) => s.trim());
        PAINT.parts.forEach((p, i) => {
          const raw = (pieces[i] || '').replace(p.suffix ? new RegExp(`${p.suffix.trim()}$`) : /$^/, '').trim();
          const k = p.options.findIndex((o) => o !== '-' && norm(o) === norm(raw));
          values[p.link] = k >= 0 ? k + 1 : p.options.indexOf('-') + 1;
        });
      } else if (stdOn.length === 1 && !yes(row[PAINT.special])) {
        values[PAINT.kind] = 1; values[PAINT.std] = stdOn[0];
      } else if (!stdOn.length && !yes(row[PAINT.special]) && textIdx >= 0) {
        values[PAINT.kind] = 1; values[PAINT.std] = textIdx + 1;
      } else {
        unmatched.push(PAINT.kind, PAINT.std, ...PAINT.parts.map((p) => p.link));
      }
    }
    // ช่องติ๊ก: ว่าง → ไม่ติ๊ก, "ทดสอบ" → ติ๊ก, ข้อความอื่น (ข้อมูลเก่า) → ติ๊กไว้แต่ไม่เขียนทับจนกว่าจะกดเอง
    for (const c of CHECK_TEXT) {
      const text = row[c.column] === null || row[c.column] === undefined ? '' : String(row[c.column]).trim();
      values[c.link] = text !== '';
      if (text && norm(text) !== norm(TEST_ON)) unmatched.push(c.link);
    }
    {
      const text = row[WITNESS.column] === null || row[WITNESS.column] === undefined ? '' : String(row[WITNESS.column]).trim();
      const how = Object.entries(WITNESS.HOW).find(([, t]) => norm(t) === norm(text));
      if (norm(text) === norm(WITNESS.NO)) values[WITNESS.has] = 1;
      else if (how) { values[WITNESS.has] = 2; values[WITNESS.how] = Number(how[0]); }
      else if (norm(text) === norm(WITNESS.YES)) values[WITNESS.has] = 2;
      else unmatched.push(WITNESS.has, WITNESS.how);
    }
    return { values, unmatched };
  }

  // แถวจาก Access → ช่องเฉพาะโปรแกรม
  function fromRecordExtras(row) {
    const out = {};
    for (const x of EXTRAS) out[x.id] = x.type === 'date' ? formatDate(row[x.column]) : (row[x.column] == null ? '' : String(row[x.column]));
    return out;
  }

  // วันนี้ในรูปแบบเดียวกับช่องวันที่ (15/10/68)
  const todayText = (d = new Date()) => formatDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);

  const api = { FIELDS, EXTRAS, fromRecordExtras, todayText, SHARED, PAINT, GROUPS: [['Setup!J109', 'Setup!K109', 'Setup!J116', 'Setup!L116', 'Setup!N116'], ['Setup!U122', 'Setup!Z122']], CONTROLS, TEXT_CHOICES, CHECK_BOOL, CHECK_TEXT, WITNESS, TEST_ON, PLACEHOLDERS, toRecord, fromRecord, fromRecordControls, parseDate, formatDate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PlanCostMapping = api;
})(typeof window !== 'undefined' ? window : globalThis);
