// test/unit/plancost.test.js — ฟอร์ม PlanCost: spec, การตรวจค่าก่อนส่งให้ Excel และการจับคู่กับ T-Data
// ไม่ต้องเปิด API / ไม่ต้องมี Excel

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { buildJob, InputError, spec, REPORTS } = require('../../excel/engine');
const M = require('../../public/plancost.mapping');
const { FIELDS: TDATA_FIELDS } = require('../../routes/tdata.fields');

const job = (payload) => buildJob({ report: 'cost', ...payload });
const errorsOf = (payload) => {
  try {
    job(payload);
  } catch (err) {
    assert.ok(err instanceof InputError, err.message);
    return err.errors;
  }
  assert.fail('ควรถูกปฏิเสธ');
};
const groupSize = (link) => Math.max(...spec.controls.filter((c) => c.kind === 'radio' && c.link === link).map((c) => c.value));

describe('spec ที่สร้างจากไฟล์ Excel', () => {
  it('มีช่องกรอก ตัวเลือก และ dropdown ครบตามที่นับได้จากไฟล์', () => {
    assert.equal(spec.inputs.length, 83); // 73 จาก macro MInput − I24, M137 + ช่องที่ macro ไม่ได้ระบุ 12 ช่อง (ดู EXTRA_INPUTS ใน tools/gen-plancost-spec.py)
    assert.equal(spec.controls.filter((c) => c.kind === 'radio').length, 50);
    assert.equal(spec.controls.filter((c) => c.kind === 'check').length, 24);
    assert.equal(spec.controls.filter((c) => c.kind === 'select').length, 30);
  });
  it('ไม่มีช่องกรอกที่อยู่กลางเซลล์รวมของช่องอื่น (เขียนลง Excel ไม่ได้) และช่องที่เคยหายมีครบ', () => {
    const box = (i) => { const [a, b] = i.range.split(':'); const p = (r) => { const m = r.match(/^([A-Z]+)(\d+)$/); return [m[1].charCodeAt(0) - 64, +m[2]]; }; const [c1, r1] = p(a); const [c2, r2] = p(b || a); return { c1, r1, c2, r2 }; };
    for (const a of spec.inputs) for (const b of spec.inputs) {
      if (a === b || a.locked) continue; // ช่องที่ล็อกไว้ = ช่วงที่ macro ล้างเท่านั้น ไม่ใช่ช่องกรอกจริง
      const A = box(a);
      assert.ok(!(b.c >= A.c1 && b.c <= A.c2 && b.r >= A.r1 && b.r <= A.r2), `${b.id} อยู่ในเซลล์รวม ${a.range}`);
    }
    for (const id of ['G24', 'K25', 'J91', 'O91', 'L124', 'K136', 'I137', 'H145', 'M145', 'K159', 'E164', 'E165']) assert.ok(spec.inputs.some((i) => i.id === id && !i.locked), id);
  });
  it('ปุ่มเลือกแต่ละกลุ่มมีเลข 1..n ต่อเนื่อง และมีตัวที่เลือกไว้ไม่เกิน 1 ตัว', () => {
    const links = [...new Set(spec.controls.filter((c) => c.kind === 'radio').map((c) => c.link))];
    assert.equal(links.length, 21);
    for (const link of links) {
      const items = spec.controls.filter((c) => c.kind === 'radio' && c.link === link);
      assert.deepEqual(items.map((i) => i.value), items.map((_, k) => k + 1), link);
      assert.ok(items.filter((i) => i.initial).length <= 1, link);
    }
  });
  it('ทุกตัวเลือกผูกกับเซลล์ในชีตที่ซ่อนอยู่ (Setup / Table01) และ dropdown มีตัวเลือก', () => {
    for (const c of spec.controls) {
      assert.match(c.link, /^(Setup|Table01)![A-Z]+\d+$/, c.id);
      if (c.kind === 'select') assert.ok(c.options.length > 0, c.id);
    }
  });
  it('ช่องที่ล็อกไว้ใน Excel (Protect Sheet) มี 8 ช่อง และไม่มีช่องไหนที่จับคู่กับ T-Data', () => {
    const locked = spec.inputs.filter((i) => i.locked).map((i) => i.id);
    assert.deepEqual(locked, ['H137', 'K151', 'E156', 'E157', 'E158', 'E159', 'E160', 'E161']);
    for (const f of M.FIELDS) assert.ok(!locked.includes(f.input), f.input);
  });
  it('ช่องกรอกอยู่ในชีตหน้าแรกและไม่ซ้ำกัน', () => {
    const ids = spec.inputs.map((i) => i.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const i of spec.inputs) assert.match(i.range, /^[A-P]\d+(:[A-P]\d+)?$/, i.id);
  });
  it('ปุ่มเลือกรายงานบนหน้าแรก (Setup!F3): 1 = ต้นทุน, 2 = การผลิต', () => {
    assert.equal(groupSize('Setup!F3'), 2);
    assert.equal(REPORTS.cost.selector, 1);
    assert.equal(REPORTS.production.selector, 2);
  });
});

describe('buildJob — ช่องกรอก', () => {
  it('ข้อความทั่วไป → เขียนเป็นข้อความ', () => {
    const w = job({ inputs: { N2: 'C-001' } }).writes[0];
    assert.deepEqual(w, { sheet: 'หน้าแรก', cell: 'N2', kind: 'text', value: 'C-001' });
  });
  it('ตัวเลขล้วน → เขียนเป็นตัวเลข (สูตรใน Excel ใช้คำนวณต่อ)', () => {
    assert.deepEqual(job({ inputs: { D21: '500' } }).writes[0].value, 500);
    assert.equal(job({ inputs: { D21: '0.5' } }).writes[0].kind, 'number');
    assert.equal(job({ inputs: { D21: 1600 } }).writes[0].kind, 'number');
  });
  it('เลขที่ขึ้นต้นด้วย 0 → เก็บเป็นข้อความ (ไม่เสียเลข 0 ข้างหน้า)', () => {
    assert.deepEqual(job({ inputs: { E18: '0261000000' } }).writes[0], { sheet: 'หน้าแรก', cell: 'E18', kind: 'text', value: '0261000000' });
  });
  it('ข้อความที่ขึ้นต้นด้วย = + - ยังเป็นข้อความ ไม่กลายเป็นสูตร', () => {
    for (const v of ['=HYPERLINK("http://x")', '+,-2x2.5', '-']) {
      assert.equal(job({ inputs: { E18: v } }).writes[0].kind, 'text', v);
    }
  });
  it('ค่าว่างในช่องที่มีสูตร → คืนสูตรเดิม / ช่องที่ไม่มีสูตร → ล้างค่า', () => {
    const withFormula = spec.inputs.find((i) => i.formula);
    const plain = spec.inputs.find((i) => !i.formula);
    assert.deepEqual(job({ inputs: { [withFormula.id]: '' } }).writes[0], { sheet: 'หน้าแรก', cell: withFormula.id, kind: 'formula', value: withFormula.formula });
    assert.deepEqual(job({ inputs: { [plain.id]: null } }).writes[0], { sheet: 'หน้าแรก', cell: plain.id, kind: 'empty' });
  });
  it('ช่องที่ล็อกไว้ใน Excel → 400 (Excel ไม่ยอมให้เขียน ทำให้สร้าง PDF ไม่ได้ทั้งไฟล์)', () => {
    for (const id of ['H137', 'E156']) {
      assert.match(errorsOf({ inputs: { [id]: 'x' } })[id], /ล็อก/);
      assert.match(errorsOf({ inputs: { [id]: '' } })[id], /ล็อก/);
    }
  });
  it('ช่องที่ไม่มีในฟอร์ม / ยาวเกิน / มีอักขระควบคุม / ไม่ใช่ข้อความ → 400', () => {
    const e = errorsOf({ inputs: { Z999: 'x', N2: 'x'.repeat(1001), E8: 'a\u0000b', K8: { a: 1 } } });
    assert.deepEqual(Object.keys(e).sort(), ['E8', 'K8', 'N2', 'Z999'].sort());
  });
  it('BVA ความยาว: 1000 ผ่าน / 1001 ไม่ผ่าน', () => {
    job({ inputs: { E18: 'ก'.repeat(1000) } });
    assert.ok(errorsOf({ inputs: { E18: 'ก'.repeat(1001) } }).E18);
  });
});

describe('buildJob — ตัวเลือก', () => {
  it('ปุ่มเลือก: 1..n ผ่าน / 0, n+1, ทศนิยม, ข้อความ ไม่ผ่าน', () => {
    const n = groupSize('Setup!F46');
    job({ controls: { 'Setup!F46': 1 } });
    job({ controls: { 'Setup!F46': n } });
    for (const v of [0, n + 1, 1.5, '1']) assert.ok(errorsOf({ controls: { 'Setup!F46': v } })['Setup!F46'], String(v));
  });
  it('ช่องติ๊ก: true/false เท่านั้น', () => {
    assert.deepEqual(job({ controls: { 'Setup!F17': true } }).writes[0], { sheet: 'Setup', cell: 'F17', kind: 'bool', value: true });
    assert.ok(errorsOf({ controls: { 'Setup!F17': 1 } })['Setup!F17']);
  });
  it('dropdown: 1..จำนวนตัวเลือก', () => {
    const sel = spec.controls.find((c) => c.kind === 'select');
    job({ controls: { [sel.link]: sel.options.length } });
    assert.ok(errorsOf({ controls: { [sel.link]: sel.options.length + 1 } })[sel.link]);
  });
  it('เซลล์ที่ไม่ใช่ตัวเลือกในฟอร์ม → 400 (เขียนเซลล์อื่นใน Excel ไม่ได้)', () => {
    assert.ok(errorsOf({ controls: { 'Setup!A1': 1 } })['Setup!A1']);
    assert.ok(errorsOf({ controls: { 'Loss!E3': 1 } })['Loss!E3']);
  });
});

describe('buildJob — รายงาน', () => {
  it('report ต้องเป็น cost หรือ production', () => {
    for (const r of [undefined, 'x', 1]) {
      assert.throws(() => buildJob({ report: r }), InputError);
    }
  });
  it('ตั้งปุ่มเลือกรายงาน (Setup!F3) ตาม report เสมอ และเป็นคำสั่งสุดท้าย แม้ส่ง F3 มาเอง', () => {
    const w1 = buildJob({ report: 'production', controls: { 'Setup!F3': 1 } }).writes;
    assert.deepEqual(w1.at(-1), { sheet: 'Setup', cell: 'F3', kind: 'number', value: 2 });
    assert.equal(w1.filter((w) => w.cell === 'F3').length, 1);
    assert.equal(buildJob({ report: 'cost' }).report.sheet, 'ต้นทุน');
    assert.equal(buildJob({ report: 'production' }).report.sheet, 'ใบสอบถามการผลิต');
  });
  it('force: true เท่านั้นที่นับ', () => {
    assert.equal(job({ force: true }).force, true);
    assert.equal(job({ force: 'true' }).force, false);
  });
  it('body ไม่ใช่ object → 400', () => {
    for (const b of [null, [], 'x']) assert.throws(() => buildJob(b), InputError);
  });
});

describe('การจับคู่ฟอร์ม ↔ T-Data', () => {
  it('ทุกคอลัมน์ที่จับคู่มีอยู่จริงใน tdata.fields.js และทุกช่องมีในฟอร์ม', () => {
    const cols = new Set(TDATA_FIELDS.map((f) => f.name));
    const inputs = new Set(spec.inputs.map((i) => i.id));
    for (const f of M.FIELDS) {
      assert.ok(inputs.has(f.input), `ไม่มีช่อง ${f.input} ในฟอร์ม`);
      if (f.column) assert.ok(cols.has(f.column), `ไม่มีคอลัมน์ ${f.column} ใน T-Data`);
    }
  });
  it('ข้อความตัวอย่างของ Excel (กรอกข้อมูล, ระบุ, BRAN/Comment) ไม่ถูกบันทึก', () => {
    const { body } = M.toRecord({ N2: 'C-1', E8: 'กรอกข้อมูล', K10: 'ระบุ', F10: ' ' });
    assert.equal(body['ชื่อผู้ขอราคา'], null);
    assert.equal(body['โครงการ'], null);
    assert.equal(body['ชื่อผู้ใช้1'], null);
  });
  it('ต้องมีเลขที่ก่อนบันทึก', () => {
    assert.ok(M.toRecord({ N2: 'กรอกข้อมูล' }).errors.N2);
    assert.ok(M.toRecord({}).errors.N2);
  });
  it('Hz: 50 → Hz50, 60 → Hz60, อื่นๆ → ไม่ติ๊กทั้งคู่', () => {
    assert.deepEqual([M.toRecord({ N2: 'x', F21: '50' }).body.Hz50, M.toRecord({ N2: 'x', F21: '50' }).body.Hz60], [true, false]);
    assert.deepEqual([M.toRecord({ N2: 'x', F21: '60' }).body.Hz50, M.toRecord({ N2: 'x', F21: '60' }).body.Hz60], [false, true]);
    assert.deepEqual([M.toRecord({ N2: 'x', F21: '' }).body.Hz50, M.toRecord({ N2: 'x', F21: '' }).body.Hz60], [false, false]);
  });
  it('ตัวเลข: "2" → 2, "1,000" → 1000, "abc" → error', () => {
    assert.equal(M.toRecord({ N2: 'x', F123: '2' }).body['จำนวนที่ต้องการ1'], 2);
    assert.equal(M.toRecord({ N2: 'x', F123: '1,000' }).body['จำนวนที่ต้องการ1'], 1000);
    assert.ok(M.toRecord({ N2: 'x', F123: 'abc' }).errors.F123);
    assert.ok(M.toRecord({ N2: 'x', O5: '1.5' }).errors.O5);
  });
  it('round-trip: บันทึกแล้วโหลดกลับ ได้ค่าเดิมทุกช่อง', () => {
    const typed = { N2: 'C-001', O5: '2', E8: 'สมชาย', K8: 'กฟภ.', F10: "Bob D'arcy", K10: 'BID-1', K11: '15/10/68', D21: '1000', E21: '3', F21: '50', G21: '+,-2x2.5', K21: '22000', N21: '400/230', E25: 'Dyn11', K25: 'ทองแดงชุบ', D33: '1500', F33: '9500', J33: '4', M33: '75', N33: '60', O33: '65', N37: '125', O37: '30', K77: '125', M77: '30', K79: '110', M79: '40', N75: 'IEC 60076-11', J91: '50', O91: '30', E92: 'อื่นๆ 1', E93: 'อื่นๆ 2', F123: '2' };
    const { body, errors } = M.toRecord(typed);
    assert.deepEqual(errors, {});
    assert.deepEqual(M.fromRecord({ ...body, 'แก้ไขครั้งที่': 2, 'จำนวนที่ต้องการ1': 2, 'WDATE-Cost': `${body['WDATE-Cost']} 00:00:00` }), typed);
  });
});

describe('การจับคู่ฟอร์ม ↔ T-Data: TECHNICAL DATA (ตัวเลือก)', () => {
  const cols = new Set(TDATA_FIELDS.map((f) => f.name));
  const selects = new Map(spec.controls.filter((c) => c.kind === 'select').map((c) => [c.link, c]));
  it('dropdown ที่จับคู่มีอยู่ในฟอร์ม และคอลัมน์มีอยู่ใน T-Data', () => {
    for (const c of M.CONTROLS) {
      const sel = selects.get(c.link);
      const radio = spec.controls.some((k) => k.kind === 'radio' && k.link === c.link);
      assert.ok(sel || radio, `ไม่มีตัวเลือก ${c.link} ในฟอร์ม`);
      if (c.options) assert.deepEqual(c.options, sel.options, `ตัวเลือกของ ${c.link} ไม่ตรงกับ Excel`);
      for (const col of c.bools ? Object.values(c.bools) : [c.column]) assert.ok(cols.has(col), `ไม่มีคอลัมน์ ${col}`);
    }
  });
  it('ข้อความของตัวเลือก TYPE / LOADING TYPE ยาวไม่เกินที่ T-Data รับ', () => {
    for (const c of M.CONTROLS.filter((k) => k.column)) {
      const max = TDATA_FIELDS.find((f) => f.name === c.column).max;
      for (const o of c.options) assert.ok(o.length <= max, `${c.column}: "${o}" ยาวเกิน ${max}`);
    }
  });
  it('ตำแหน่ง Tap: On HV → HV-SIDE, On LV → LV-SIDE / ชนิดตัวนำ: ทองแดง → ชนิดตัวนำ1, อลูมิเนียม → ชนิดตัวนำ2', () => {
    const b1 = M.toRecord({ N2: 'x' }, { 'Setup!J24': 1, 'Setup!K34': 2 }).body;
    assert.deepEqual([b1['HV-SIDE'], b1['LV-SIDE'], b1['ชนิดตัวนำ1'], b1['ชนิดตัวนำ2']], [true, false, false, true]);
    const b2 = M.toRecord({ N2: 'x' }, { 'Setup!J24': 2, 'Setup!K34': 1 }).body;
    assert.deepEqual([b2['HV-SIDE'], b2['LV-SIDE'], b2['ชนิดตัวนำ1'], b2['ชนิดตัวนำ2']], [false, true, true, false]);
  });
  it('TYPE / LOADING TYPE เก็บข้อความตัวเลือก และ "-" เก็บเป็นค่าว่าง', () => {
    const b = M.toRecord({ N2: 'x' }, { 'Setup!E34': 3, 'Setup!R34': 5 }).body;
    assert.equal(b.TYPE, 'HERMETICALLY SEALED');
    assert.equal(b['LOADING TYPE'], 'CONVENTIONAL LOAD');
    assert.equal(M.toRecord({ N2: 'x' }, { 'Setup!E34': 7 }).body.TYPE, null);
  });
  it('ไม่ส่งตัวเลือกมา = ไม่แตะคอลัมน์ (โหลดรายการที่ค่าไม่ตรงตัวเลือกแล้วบันทึก ข้อมูลเดิมไม่หาย)', () => {
    const b = M.toRecord({ N2: 'x' }).body;
    for (const col of ['HV-SIDE', 'LV-SIDE', 'TYPE', 'LOADING TYPE', 'ชนิดตัวนำ1', 'ชนิดตัวนำ2']) assert.ok(!(col in b), col);
  });
  it('โหลดกลับ: ค่าที่ตรงตัวเลือกได้ → เลือกให้, ติ๊กทั้ง HV และ LV หรือข้อความที่ไม่มีในรายการ → ไม่เลือก (unmatched)', () => {
    const r = M.fromRecordControls({ 'HV-SIDE': -1, 'LV-SIDE': 0, TYPE: 'hermetically sealed ', 'LOADING TYPE': 'ไม่มีในรายการ', 'ชนิดตัวนำ1': true, 'ชนิดตัวนำ2': true });
    assert.equal(r.values['Setup!J24'], 1);
    assert.equal(r.values['Setup!E34'], 3);
    for (const link of ['Setup!K34', 'Setup!R34']) assert.ok(r.unmatched.includes(link) && !(link in r.values), link);
  });
  it('round-trip ตัวเลือก: บันทึกแล้วโหลดกลับได้ตัวเลือกเดิม', () => {
    for (const ctl of [{ 'Setup!J24': 2, 'Setup!K34': 1, 'Setup!E34': 1, 'Setup!R34': 7 }, { 'Setup!J24': 1, 'Setup!K34': 2, 'Setup!E34': 6, 'Setup!R34': 1 }]) {
      const { body } = M.toRecord({ N2: 'x' }, ctl);
      const back = M.fromRecordControls(body).values;
      for (const [k, v] of Object.entries(ctl)) assert.equal(back[k], v, k);
    }
  });
});

describe('ชนิดตัวนำ ทองแดง / อลูมิเนียม / อื่นๆ และหมายเหตุ', () => {
  const { EXTRA_SELECT_OPTIONS } = require('../../excel/engine');
  it('ทองแดง → ชนิดตัวนำ1, อลูมิเนียม → ชนิดตัวนำ2, อื่นๆ → ชนิดตัวนำ3 (ติ๊กตัวเดียว)', () => {
    for (const [v, want] of [[1, [true, false, false]], [2, [false, true, false]], [3, [false, false, true]]]) {
      const b = M.toRecord({ N2: 'x' }, { 'Setup!K34': v }).body;
      assert.deepEqual([b['ชนิดตัวนำ1'], b['ชนิดตัวนำ2'], b['ชนิดตัวนำ3']], want, String(v));
      assert.equal(M.fromRecordControls(b).values['Setup!K34'], v);
    }
  });
  it('หมายเหตุ (K25) บันทึกลง OHTER-1 และว่าง → null', () => {
    assert.equal(M.toRecord({ N2: 'x', K25: ' ใช้ทองแดงชุบ ' }).body['OHTER-1'], 'ใช้ทองแดงชุบ');
    assert.equal(M.toRecord({ N2: 'x', K25: '' }).body['OHTER-1'], null);
    assert.equal(M.fromRecord({ 'OHTER-1': 'abc' }).K25, 'abc');
  });
  it('ตัวเลือก "อื่นๆ" ในโปรแกรมตรงกับที่ engine รู้จัก', () => {
    const c = M.CONTROLS.find((k) => k.link === 'Setup!K34');
    assert.deepEqual(c.extraOptions, EXTRA_SELECT_OPTIONS['Setup!K34'].map((o) => o.label));
  });
  it('PDF: เลือกอื่นๆ (3) → Excel ได้ K34 = 3 และใบรายงานแสดง "อื่นๆ" (Setup!K33)', () => {
    const { writes } = job({ controls: { 'Setup!K34': 3 } });
    assert.ok(writes.some((w) => w.sheet === 'Setup' && w.cell === 'K34' && w.value === 3));
    assert.ok(writes.some((w) => w.sheet === 'Setup' && w.cell === 'K33' && w.kind === 'text' && w.value === 'อื่นๆ'));
    assert.ok(!job({ controls: { 'Setup!K34': 2 } }).writes.some((w) => w.cell === 'K33'));
    assert.ok(errorsOf({ controls: { 'Setup!K34': 4 } })['Setup!K34']);
  });
  it('PDF: หมายเหตุ K25 เขียนเป็นข้อความ / ว่าง → คืนสูตรเดิม =Setup!L38', () => {
    assert.ok(job({ inputs: { K25: 'ทองแดงชุบ' } }).writes.some((w) => w.cell === 'K25' && w.kind === 'text'));
    assert.ok(job({ inputs: { K25: '' } }).writes.some((w) => w.cell === 'K25' && w.kind === 'formula' && w.value === '=Setup!L38'));
  });
});

describe('มาตรฐาน Loss (GUARANTEED)', () => {
  const radios = spec.controls.filter((c) => c.kind === 'radio' && c.link === 'Setup!F46');
  it('ปุ่ม 1 = IEC, 3 = TIS อยู่แถวเดียวกัน (แถวบน), ปุ่ม 2 = พิเศษ อยู่แถวล่าง ตามไฟล์ Excel', () => {
    const y = Object.fromEntries(radios.map((r) => [r.value, r.y]));
    assert.ok(Math.abs(y[1] - y[3]) < 10 && y[2] > y[1] + 10, JSON.stringify(y));
    const x = Object.fromEntries(radios.map((r) => [r.value, r.x]));
    assert.ok(x[1] < x[3], 'IEC อยู่ซ้าย TIS อยู่ขวา');
  });
  it('IEC → LOSS-STD, TIS → LOSS-STDEXE, พิเศษ → LOSS-SPC1 (ติ๊กตัวเดียว) และโหลดกลับได้ปุ่มเดิม', () => {
    for (const [v, want] of [[1, [true, false, false]], [3, [false, true, false]], [2, [false, false, true]]]) {
      const b = M.toRecord({ N2: 'x' }, { 'Setup!F46': v }).body;
      assert.deepEqual([b['LOSS-STD'], b['LOSS-STDEXE'], b['LOSS-SPC1']], want, String(v));
      assert.equal(M.fromRecordControls(b).values['Setup!F46'], v);
    }
  });
  it('ไม่ได้เลือกปุ่มไหน → ไม่แตะ 3 คอลัมน์นี้', () => {
    const b = M.toRecord({ N2: 'x' }, {}).body;
    for (const col of ['LOSS-STD', 'LOSS-STDEXE', 'LOSS-SPC1']) assert.ok(!(col in b), col);
  });
});

describe('GUARANTEED: TEMP RISE, IMPULSE และ TOLERANCE', () => {
  const radio = (link) => spec.controls.filter((c) => c.kind === 'radio' && c.link === link);
  it('TEMP RISE OIL → TEMP2, WIND. → TEMP3, IMPULSE HV → IMPULSE2, LV → IMPULSE3', () => {
    const b = M.toRecord({ N2: 'x', N33: '60', O33: '65', N37: '125', O37: '30' }).body;
    assert.deepEqual([b.TEMP2, b.TEMP3, b.IMPULSE2, b.IMPULSE3], ['60', '65', '125', '30']);
  });
  it('ยาวเกิน 25 ตัว (ขนาดคอลัมน์ใน T-Data) → แจ้งที่ช่องนั้น', () => {
    assert.ok(M.toRecord({ N2: 'x', N37: 'x'.repeat(26) }).errors.N37);
    assert.ok(M.toRecord({ N2: 'x', F37: 'x'.repeat(26) }, { 'Setup!E53': 3 }).errors.F37);
    for (const c of M.TEXT_CHOICES) assert.equal(TDATA_FIELDS.find((f) => f.name === c.column).max, c.max, c.column);
  });
  it('ปุ่ม TOLERANCE ตรงกับไฟล์ Excel: Loss 1 = IEC, 2 = +0% (แถวบน), 3 = อื่นๆ (แถวล่าง) / % Z 1 = IEC, 2 = อื่นๆ', () => {
    const l = Object.fromEntries(radio('Setup!E53').map((r) => [r.value, r]));
    assert.ok(Math.abs(l[1].y - l[2].y) < 10 && l[1].x < l[2].x && l[3].y > l[1].y + 10);
    const z = Object.fromEntries(radio('Setup!I53').map((r) => [r.value, r]));
    assert.ok(z[2].y > z[1].y + 10);
    assert.ok(spec.inputs.some((i) => i.id === 'F37') && spec.inputs.some((i) => i.id === 'K37'));
  });
  it('TOLERANCE ของ Loss → TOL4: IEC → "IEC 60076-1", +0% → "+ 0%", อื่นๆ → ข้อความที่พิมพ์ใน F37', () => {
    assert.equal(M.toRecord({ N2: 'x' }, { 'Setup!E53': 1 }).body.TOL4, 'IEC 60076-1');
    assert.equal(M.toRecord({ N2: 'x' }, { 'Setup!E53': 2 }).body.TOL4, '+ 0%');
    assert.equal(M.toRecord({ N2: 'x', F37: ' ±10% ' }, { 'Setup!E53': 3 }).body.TOL4, '±10%');
    assert.equal(M.toRecord({ N2: 'x', F37: '' }, { 'Setup!E53': 3 }).body.TOL4, null);
  });
  it('TOLERANCE ของ % Z → TOL7: IEC → "IEC 60076-1", อื่นๆ → ข้อความที่พิมพ์ใน K37', () => {
    assert.equal(M.toRecord({ N2: 'x' }, { 'Setup!I53': 1 }).body.TOL7, 'IEC 60076-1');
    assert.equal(M.toRecord({ N2: 'x', K37: '±7.5%' }, { 'Setup!I53': 2 }).body.TOL7, '±7.5%');
  });
  it('ไม่ได้เลือกปุ่ม → ไม่แตะ TOL4 / TOL7', () => {
    const b = M.toRecord({ N2: 'x', F37: 'abc' }, {}).body;
    assert.ok(!('TOL4' in b) && !('TOL7' in b));
  });
  it('โหลดกลับ: ข้อความตรงค่าปุ่ม → เลือกปุ่มนั้น (ไม่สนช่องว่าง/ตัวพิมพ์), ข้อความอื่น → เลือกอื่นๆ และใส่ข้อความในช่องระบุ, ว่าง → ไม่เลือก', () => {
    const r = M.fromRecordControls({ TOL4: '+0%', TOL7: 'iec 60076-1' });
    assert.equal(r.values['Setup!E53'], 2);
    assert.equal(r.values['Setup!I53'], 1);
    const o = M.fromRecordControls({ TOL4: '±10%', TOL7: '' });
    assert.equal(o.values['Setup!E53'], 3);
    assert.ok(o.unmatched.includes('Setup!I53'));
    const inputs = M.fromRecord({ TOL4: '±10%', TOL7: 'IEC 60076-1' });
    assert.equal(inputs.F37, '±10%');
    assert.ok(!('K37' in inputs));
  });
  it('round-trip ทุกปุ่ม', () => {
    for (const [ctl, typed] of [[{ 'Setup!E53': 1, 'Setup!I53': 1 }, {}], [{ 'Setup!E53': 2, 'Setup!I53': 2 }, { K37: '±10%' }], [{ 'Setup!E53': 3, 'Setup!I53': 2 }, { F37: '±5%', K37: '7.5%' }]]) {
      const { body } = M.toRecord({ N2: 'x', ...typed }, ctl);
      const back = M.fromRecordControls(body).values;
      assert.equal(back['Setup!E53'], ctl['Setup!E53']);
      assert.equal(back['Setup!I53'], ctl['Setup!I53']);
      const inputs = M.fromRecord(body);
      for (const [k, v] of Object.entries(typed)) assert.equal(inputs[k], v, k);
    }
  });
});

describe('TEST (หมวด 6)', () => {
  const byLink = (link) => spec.controls.filter((c) => c.link === link);
  it('ช่องติ๊กข้อ 4–8 มีอยู่ในฟอร์ม เรียงลงมาตามข้อ 4, 5, 6, 7, 8', () => {
    const ys = M.CHECK_TEXT.map((c) => { const k = byLink(c.link); assert.equal(k.length, 1, c.link); assert.equal(k[0].kind, 'check'); return k[0].y; });
    assert.deepEqual([...ys].sort((a, b) => a - b), ys);
  });
  it('ติ๊ก → "ทดสอบ", ไม่ติ๊ก → ว่าง: PD → HVTemp-Gua, PF → LVTemp-Gua, SOUND → NL-CAL, VIBRATION → IMP-CAL, PI → OilTemp-CAL', () => {
    const on = Object.fromEntries(M.CHECK_TEXT.map((c) => [c.link, true]));
    const b = M.toRecord({ N2: 'x' }, on).body;
    assert.deepEqual(['HVTemp-Gua', 'LVTemp-Gua', 'NL-CAL', 'IMP-CAL', 'OilTemp-CAL'].map((c) => b[c]), Array(5).fill('ทดสอบ'));
    const off = M.toRecord({ N2: 'x' }, Object.fromEntries(M.CHECK_TEXT.map((c) => [c.link, false]))).body;
    assert.deepEqual(['HVTemp-Gua', 'LVTemp-Gua', 'NL-CAL', 'IMP-CAL', 'OilTemp-CAL'].map((c) => off[c]), Array(5).fill(null));
  });
  it('PD ภายใน/ภายนอก → Remark-WO เฉพาะตอนติ๊ก PD (ไม่ติ๊ก = ไม่แตะ)', () => {
    assert.equal(M.toRecord({ N2: 'x' }, { 'Setup!F137': true, 'Table01!B41': 2 }).body['Remark-WO'], 'ภายนอก');
    assert.ok(!('Remark-WO' in M.toRecord({ N2: 'x' }, { 'Setup!F137': false, 'Table01!B41': 2 }).body));
  });
  it('Uncertainty Yes/No → LVTemp-CAL', () => {
    assert.equal(M.toRecord({ N2: 'x' }, { 'Setup!H157': 1 }).body['LVTemp-CAL'], 'Yes');
    assert.equal(M.toRecord({ N2: 'x' }, { 'Setup!H157': 2 }).body['LVTemp-CAL'], 'No');
    assert.equal(M.fromRecordControls({ 'LVTemp-CAL': 'no' }).values['Setup!H157'], 2);
    assert.ok(M.fromRecordControls({ 'LVTemp-CAL': 'อื่น' }).unmatched.includes('Setup!H157'));
  });
  it('ROUTINE TEST: IEC → IEC60076, ANSI/IEEE → IEEE, อื่นๆ → OTHER01, มอก.384 → มอก (ติ๊กตัวเดียว) และโหลดกลับได้', () => {
    const cols = ['IEC60076', 'IEEE', 'OTHER01', 'มอก'];
    for (const v of [1, 2, 3, 4]) {
      const b = M.toRecord({ N2: 'x' }, { 'Setup!E124': v }).body;
      assert.deepEqual(cols.map((c) => b[c]), cols.map((_, i) => i + 1 === v), String(v));
      assert.equal(M.fromRecordControls(b).values['Setup!E124'], v);
    }
    assert.equal(M.toRecord({ N2: 'x', N75: 'IEC 60076-11' }).body.OTHER02, 'IEC 60076-11');
  });
  it('ROUTINE TEST: ปุ่ม 1–3 ตรงกับ Excel (IEC ซ้าย, ANSI กลาง, อื่นๆ ขวา) และปุ่มมอก.384 วางใต้ IEC ในแถวที่ว่าง (76)', () => {
    const r = Object.fromEntries(byLink('Setup!E124').map((c) => [c.value, c]));
    assert.ok(r[1].x < r[2].x && r[2].x < r[3].x);
    const x = M.CONTROLS.find((c) => c.link === 'Setup!E124').extraRadios[0];
    assert.equal(x.value, 4);
    assert.ok(Math.abs(x.x - r[1].x) < 5 && x.y > r[1].y + 20);
    assert.ok(!spec.cells.some((c) => c.r === 76 && c.t), 'แถว 76 ต้องว่าง');
  });
  it('PDF: มอก.384 → Excel ได้ E124 = 4 และใบรายงานแสดง "มอก.384" (Setup!G123)', () => {
    const { EXTRA_RADIO_OPTIONS } = require('../../excel/engine');
    assert.deepEqual(EXTRA_RADIO_OPTIONS['Setup!E124'].map((o) => o.label), M.CONTROLS.find((c) => c.link === 'Setup!E124').extraRadios.map((x) => x.label));
    const { writes } = job({ controls: { 'Setup!E124': 4 } });
    assert.ok(writes.some((w) => w.sheet === 'Setup' && w.cell === 'E124' && w.value === 4));
    assert.ok(writes.some((w) => w.sheet === 'Setup' && w.cell === 'G123' && w.value === 'มอก.384'));
    assert.ok(!job({ controls: { 'Setup!E124': 1 } }).writes.some((w) => w.cell === 'G123'));
    assert.ok(errorsOf({ controls: { 'Setup!E124': 5 } })['Setup!E124']);
  });
  it('TYPE TEST: ติ๊ก IMPULSE → IMPULSE1, CHOPPED → CHOPPED-TEST1, TEMP RISE → TEMP1 และโหลดกลับได้', () => {
    const ctl = { 'Setup!I124': true, 'Setup!I125': false, 'Setup!F155': true };
    const b = M.toRecord({ N2: 'x' }, ctl).body;
    assert.deepEqual([b.IMPULSE1, b['CHOPPED-TEST1'], b.TEMP1], [true, false, true]);
    const back = M.fromRecordControls(b).values;
    for (const [k, v] of Object.entries(ctl)) assert.equal(back[k], v, k);
  });
  it('TYPE TEST: CHOPPED WAVE HV → CHOPPED-TEST2, LV → CHOPPED-TEST3', () => {
    const b = M.toRecord({ N2: 'x', K79: '110', M79: '40' }).body;
    assert.deepEqual([b['CHOPPED-TEST2'], b['CHOPPED-TEST3']], ['110', '40']);
  });
  it('IMPULSE HV/LV: หมวด 3 (N37/O37) และหมวด 6 (K77/M77) ใช้ IMPULSE2/IMPULSE3 เดียวกัน', () => {
    assert.equal(M.toRecord({ N2: 'x', K77: '125' }).body.IMPULSE2, '125');
    assert.equal(M.toRecord({ N2: 'x', N37: '125', K77: '125' }).body.IMPULSE2, '125');
    assert.equal(M.toRecord({ N2: 'x', O37: '', M77: '30' }).body.IMPULSE3, '30');
    assert.ok(M.toRecord({ N2: 'x', N37: '125', K77: '95' }).errors.K77, 'ค่าไม่ตรงกัน → แจ้ง');
    assert.equal(M.toRecord({ N2: 'x', K77: 'ป้อนข้อมูล' }).body.IMPULSE2, null, 'ข้อความแนะนำของ Excel ไม่นับ');
    const back = M.fromRecord({ IMPULSE2: '125', IMPULSE3: '30' });
    assert.deepEqual([back.N37, back.K77, back.O37, back.M77], ['125', '125', '30', '30']);
  });
  it('OIL TEST: ช่องติ๊กเรียงซ้ายไปขวา DGA, BDV, WATER, PF ตามไฟล์ Excel', () => {
    const xs = M.CHECK_BOOL.filter((c) => c.label.startsWith('OIL TEST')).map((c) => { const k = byLink(c.link); assert.equal(k.length, 1, c.link); assert.equal(k[0].kind, 'check'); return k[0].x; });
    assert.deepEqual([...xs].sort((a, b) => a - b), xs);
    const row = spec.cells.filter((c) => c.r === 82 && c.t).map((c) => c.t.trim());
    assert.deepEqual(row.slice(1), ['DGA', 'BREAK DOWN VOLTAGE', 'WATER CONTENT', 'POWER FACTOR']);
  });
  it('OIL TEST: DGA → NL-Gua, BDV → LL-Gua, WATER → IMP-Gua, PF → OilTemp-Gua (ติ๊กแยกกันได้) และโหลดกลับได้', () => {
    const ctl = { 'Setup!E129': true, 'Setup!E130': false, 'Setup!E131': true, 'Setup!E132': false };
    const b = M.toRecord({ N2: 'x' }, ctl).body;
    assert.deepEqual([b['NL-Gua'], b['LL-Gua'], b['IMP-Gua'], b['OilTemp-Gua']], [true, false, true, false]);
    const back = M.fromRecordControls({ 'NL-Gua': -1, 'LL-Gua': 0, 'IMP-Gua': true, 'OilTemp-Gua': null }).values;
    for (const [k, v] of Object.entries(ctl)) assert.equal(back[k], v, k);
    assert.ok(!('NL-Gua' in M.toRecord({ N2: 'x' }, {}).body));
  });
  it('การเข้าดูการทดสอบ → Test33: ไม่มี / เข้าโรงงาน / Video conference / มี และโหลดกลับได้', () => {
    const cases = [[{ 'Setup!U122': 1 }, 'ไม่มี'], [{ 'Setup!U122': 2, 'Setup!Z122': 1 }, 'เข้าโรงงาน'], [{ 'Setup!U122': 2, 'Setup!Z122': 2 }, 'Video conference'], [{ 'Setup!U122': 2 }, 'มี'], [{ 'Setup!Z122': 2 }, 'Video conference']];
    for (const [ctl, want] of cases) {
      const b = M.toRecord({ N2: 'x' }, ctl).body;
      assert.equal(b.Test33, want, JSON.stringify(ctl));
      const back = M.fromRecordControls(b).values;
      assert.equal(back['Setup!U122'], want === 'ไม่มี' ? 1 : 2);
    }
    assert.ok(Buffer.byteLength('Video conference') <= 70);
  });
  it('LEAK TEST: EKARAT → LVTemp-TEST, CUSTOMER → HVTemp-TEST, kPa (J91) → IMP-TEST, Pressure (O91) → OilTemp-TEST', () => {
    const e = M.toRecord({ N2: 'x' }, { 'Setup!S129': 1 }).body;
    assert.deepEqual([e['LVTemp-TEST'], e['HVTemp-TEST']], [true, false]);
    const c = M.toRecord({ N2: 'x', J91: '50', O91: '30' }, { 'Setup!S129': 2 }).body;
    assert.deepEqual([c['LVTemp-TEST'], c['HVTemp-TEST'], c['IMP-TEST'], c['OilTemp-TEST']], [false, true, 50, 30]);
  });
  it('kPa ต้องเป็นจำนวนเต็ม (คอลัมน์ใน Access เป็น Integer) และคำว่า "ระบุ" ไม่ถูกบันทึก', () => {
    assert.ok(M.toRecord({ N2: 'x', J91: '50.5' }).errors.J91);
    assert.ok(M.toRecord({ N2: 'x', O91: 'abc' }).errors.O91);
    assert.equal(M.toRecord({ N2: 'x', O91: 'ระบุ' }).body['OilTemp-TEST'], null);
  });
  it('อื่นๆ บรรทัดแรก → OTHER22, บรรทัดสอง → Other33', () => {
    const b = M.toRecord({ N2: 'x', E92: 'ข้อ 1', E93: 'ข้อ 2' }).body;
    assert.deepEqual([b.OTHER22, b.Other33], ['ข้อ 1', 'ข้อ 2']);
  });
  it('ช่อง kPa (J91, O91) ส่งให้ Excel ได้: J91 ว่าง → คืนสูตรเดิม, O91 เป็นตัวเลข', () => {
    assert.ok(job({ inputs: { J91: '' } }).writes.some((w) => w.cell === 'J91' && w.kind === 'formula'));
    assert.ok(job({ inputs: { O91: '30' } }).writes.some((w) => w.cell === 'O91' && w.kind === 'number' && w.value === 30));
  });
  it('ข้อมูลเก่าที่ไม่ใช่ "ทดสอบ" → ติ๊กไว้แต่ไม่เขียนทับ (unmatched)', () => {
    const r = M.fromRecordControls({ 'NL-CAL': '75 dB' });
    assert.equal(r.values['Setup!F141'], true);
    assert.ok(r.unmatched.includes('Setup!F141'));
  });
});

describe('สี (หมวด 5)', () => {
  const sel = (link) => spec.controls.find((c) => c.link === link);
  it('ตัวเลือกสีในโปรแกรมตรงกับไฟล์ Excel', () => {
    assert.deepEqual(M.PAINT.STD_OPTIONS, sel('Setup!K109').options);
    for (const p of M.PAINT.parts) assert.deepEqual(p.options, sel(p.link).options, p.link);
    for (const col of ['สีน้ำRAL7036', 'สีน้ำLIGHT', 'สีพิเศษ', 'HVTemp-CAL', 'NL-TEST']) assert.ok(TDATA_FIELDS.some((f) => f.name === col), col);
  });
  it('มาตรฐานเอกรัฐ RAL7036 → ติ๊ก สีน้ำRAL7036 / RAL7038 → ติ๊ก สีน้ำLIGHT / RAL7042, Housing → ข้อความลง NL-TEST', () => {
    const rec = (std) => M.toRecord({ N2: 'x' }, { 'Setup!J109': 1, 'Setup!K109': std }).body;
    const pick = (b) => [b['สีน้ำRAL7036'], b['สีน้ำLIGHT'], b['สีพิเศษ'], b['NL-TEST'], b['HVTemp-CAL']];
    assert.deepEqual(pick(rec(1)), [true, false, false, null, null]);
    assert.deepEqual(pick(rec(2)), [false, true, false, null, null]);
    assert.deepEqual(pick(rec(3)), [false, false, false, 'สี โพลียูริเทน RAL 7042', null]);
    assert.deepEqual(pick(rec(4)), [false, false, false, 'Housing สีฝุ่น RAL7032', null]);
    for (const std of [1, 2, 3, 4]) assert.equal(M.fromRecordControls(rec(std)).values['Setup!K109'], std);
  });
  it('พิเศษ → ติ๊ก สีพิเศษ และต่อ ชนิดสี / เฉดสี / ความหนา ลง HVTemp-CAL ("-" ใช้ข้อความที่พิมพ์)', () => {
    const b = M.toRecord({ N2: 'x', J68: 'RAL 9010' }, { 'Setup!J109': 2, 'Setup!J116': 4, 'Setup!L116': 6, 'Setup!N116': 2 }).body;
    assert.deepEqual([b['สีน้ำRAL7036'], b['สีน้ำLIGHT'], b['สีพิเศษ'], b['NL-TEST']], [false, false, true, null]);
    assert.equal(b['HVTemp-CAL'], 'โพลียูริเทน / RAL 9010 / 160 ไมครอน');
    const v = M.fromRecordControls(b).values;
    assert.deepEqual([v['Setup!J109'], v['Setup!J116'], v['Setup!L116'], v['Setup!N116']], [2, 4, 6, 2]);
    assert.equal(M.fromRecord(b).J68, 'RAL 9010');
  });
  it('พิเศษ: เฉดสีที่มี "/" อยู่ในชื่อ (MUNSELL 5Y7/1) โหลดกลับได้ถูก', () => {
    const b = M.toRecord({ N2: 'x' }, { 'Setup!J109': 2, 'Setup!J116': 1, 'Setup!L116': 5, 'Setup!N116': 1 }).body;
    assert.equal(b['HVTemp-CAL'], 'สีน้ำ / MUNSELL 5Y7/1 / 80 ไมครอน');
    const v = M.fromRecordControls(b).values;
    assert.deepEqual([v['Setup!J116'], v['Setup!L116'], v['Setup!N116']], [1, 5, 1]);
  });
  it('พิเศษยาวเกิน 50 ตัว → แจ้ง / ไม่ได้เลือกมาตรฐานหรือพิเศษ → ไม่แตะคอลัมน์สี', () => {
    assert.ok(M.toRecord({ N2: 'x', E68: 'x'.repeat(45), J68: 'abcdefgh' }, { 'Setup!J109': 2, 'Setup!J116': 6, 'Setup!L116': 6, 'Setup!N116': 4 }).errors.E68);
    const b = M.toRecord({ N2: 'x' }, { 'Setup!K109': 1 }).body;
    for (const c of ['สีน้ำRAL7036', 'สีน้ำLIGHT', 'สีพิเศษ', 'NL-TEST', 'HVTemp-CAL']) assert.ok(!(c in b), c);
  });
  it('อื่นๆ (E70) → NL-TEST: เลือก RAL7036/7038/พิเศษ → เก็บข้อความอื่นๆ อย่างเดียว, RAL7042/Housing → "<สี> / <อื่นๆ>" และโหลดกลับแยกได้', () => {
    const cases = [
      [{ 'Setup!J109': 1, 'Setup!K109': 1 }, 'ทาซ้ำ 2 ชั้น', 'ทาซ้ำ 2 ชั้น'],
      [{ 'Setup!J109': 1, 'Setup!K109': 3 }, 'ทาซ้ำ 2 ชั้น', 'สี โพลียูริเทน RAL 7042 / ทาซ้ำ 2 ชั้น'],
      [{ 'Setup!J109': 2, 'Setup!J116': 1, 'Setup!L116': 1, 'Setup!N116': 1 }, 'ทาซ้ำ', 'ทาซ้ำ'],
      [{ 'Setup!J109': 1, 'Setup!K109': 4 }, '', 'Housing สีฝุ่น RAL7032'],
    ];
    for (const [ctl, e70, want] of cases) {
      const b = M.toRecord({ N2: 'x', E70: e70 }, ctl).body;
      assert.equal(b['NL-TEST'], want);
      const v = M.fromRecordControls(b).values;
      assert.equal(v['Setup!J109'], ctl['Setup!J109']);
      if (ctl['Setup!K109']) assert.equal(v['Setup!K109'], ctl['Setup!K109']);
      assert.equal(M.fromRecord(b).E70 || '', e70);
    }
  });
  it('ข้อมูลเก่าที่ติ๊กหลายอันพร้อมกัน → ไม่เลือกให้ และไม่เขียนทับ (ทั้งชุด)', () => {
    const r = M.fromRecordControls({ 'สีน้ำRAL7036': true, 'สีพิเศษ': true });
    for (const l of ['Setup!J109', 'Setup!K109', 'Setup!J116']) assert.ok(r.unmatched.includes(l), l);
    assert.ok(M.GROUPS.some((g) => g.includes('Setup!J109') && g.includes('Setup!N116')));
  });
});

describe('วันที่รับ (ADATE-Cost) — ช่องที่มีเฉพาะในโปรแกรม', () => {
  it('อยู่บนแถบหัว หน้าช่องเลขที่ (N2) และไม่ทับข้อความ "เลขที่ :"', () => {
    const x = M.EXTRAS.find((e) => e.column === 'ADATE-Cost');
    const colX = (c) => spec.cols.slice(0, c - 1).reduce((a, b) => a + b, 0);
    assert.ok(x.x + x.w <= colX(13) + 2, 'ต้องจบก่อนคอลัมน์ M ("เลขที่ :")');
    assert.ok(TDATA_FIELDS.find((f) => f.name === 'ADATE-Cost').type === 'date');
  });
  it('15/10/68 → 2025-10-15 ลง ADATE-Cost, ผิดรูปแบบ → แจ้งที่ช่องนั้น, ไม่ส่งมา → ไม่แตะ', () => {
    assert.equal(M.toRecord({ N2: 'x' }, {}, { xADATE: '15/10/68' }).body['ADATE-Cost'], '2025-10-15');
    assert.ok(M.toRecord({ N2: 'x' }, {}, { xADATE: '32/10/68' }).errors.xADATE);
    assert.equal(M.toRecord({ N2: 'x' }, {}, { xADATE: '' }).body['ADATE-Cost'], null);
    assert.ok(!('ADATE-Cost' in M.toRecord({ N2: 'x' }).body));
  });
  it('โหลดกลับเป็นรูปแบบ 15/10/68 และวันนี้แสดงเป็น พ.ศ. 2 หลัก', () => {
    assert.equal(M.fromRecordExtras({ 'ADATE-Cost': '2025-10-15 00:00:00' }).xADATE, '15/10/68');
    assert.equal(M.todayText(new Date(2026, 11, 9)), '09/12/69');
  });
  it('ช่องเฉพาะโปรแกรมไม่ถูกส่งไปให้ Excel (engine ปฏิเสธ id ที่ไม่มีในฟอร์ม)', () => {
    assert.ok(errorsOf({ inputs: { xADATE: '15/10/68' } }).xADATE);
  });
});

describe('สร้าง PDF เร็วขึ้น: ไม่เขียนเซลล์ที่ค่าเหมือนแม่แบบ', () => {
  const engine = require('../../excel/engine');
  const defaults = require('../../excel/template-defaults.json');
  it('template-defaults.json มีทุกเซลล์ที่โปรแกรมเขียน และตรงกับไฟล์ .xlsm (sha256)', () => {
    const crypto = require('node:crypto');
    const fs = require('node:fs');
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(engine.TEMPLATE)).digest('hex'), defaults.sha256, 'แก้ .xlsm แล้ว → รัน python tools/gen-template-defaults.py');
    for (const i of spec.inputs) assert.ok(`${spec.sheet}!${i.id}` in defaults.cells, i.id);
    for (const c of spec.controls) assert.ok(c.link in defaults.cells, c.link);
  });
  it('ข้ามเฉพาะค่าที่เหมือนแม่แบบจริง: สูตรเดิม, ตัวเลข/ข้อความเดิม, ช่องว่างที่แม่แบบก็ว่าง', () => {
    const W = (cell, kind, value, sheet = spec.sheet) => ({ sheet, cell, kind, value });
    assert.ok(engine.sameAsTemplate(W('K11', 'formula', '=Setup!M7')));       // คืนสูตรเดิม
    assert.ok(engine.sameAsTemplate(W('D21', 'number', 500)));                 // ค่าเริ่มต้น 500
    assert.ok(!engine.sameAsTemplate(W('D21', 'number', 1000)));
    assert.ok(engine.sameAsTemplate(W('N2', 'text', 'กรอกข้อมูล')));
    assert.ok(!engine.sameAsTemplate(W('N2', 'empty')), 'แม่แบบมีคำว่า "กรอกข้อมูล" → ต้องล้าง');
    assert.ok(!engine.sameAsTemplate(W('K11', 'text', '15/10/68')), 'แม่แบบเป็นสูตร → เขียนข้อความทับเสมอ');
    assert.ok(!engine.sameAsTemplate(W('K109', 'number', 2, 'Setup')), 'เซลล์ลิงก์ที่เป็นสูตรในแม่แบบ → เขียนเสมอ');
    assert.ok(!engine.sameAsTemplate(W('ZZ999', 'number', 1)), 'ไม่รู้จัก → เขียน');
  });
  it('ข้อมูลแบบที่โปรแกรมส่ง (ส่วนใหญ่เป็นค่าเริ่มต้น) เหลือเซลล์ที่ต้องเขียนไม่ถึงครึ่ง', () => {
    const inputs = {};
    for (const i of spec.inputs) if (!i.locked) inputs[i.id] = '';
    const controls = {};
    for (const c of spec.controls) {
      if (c.link === 'Setup!F3') continue;
      if (c.kind === 'radio' && c.initial) controls[c.link] = c.value;
      if (c.kind === 'check') controls[c.link] = !!c.initial;
      if (c.kind === 'select') controls[c.link] = c.initial || 1;
    }
    const { writes } = job({ inputs, controls });
    const kept = engine.trimWrites(writes);
    assert.ok(kept.length < writes.length / 2, `${kept.length} / ${writes.length}`);
  });
});

describe('ช่อง Hz เป็นตัวเลือก 50 / 60', () => {
  it('ตัวเลือกของ Hz มีแค่ 50 กับ 60 และค่าเริ่มต้นใน Excel (50) อยู่ในตัวเลือก', () => {
    const hz = M.FIELDS.find((f) => f.input === 'F21');
    assert.deepEqual(hz.choices, ['50', '60']);
    assert.ok(hz.choices.includes(spec.inputs.find((i) => i.id === 'F21').initial));
  });
  it('เลือก 50 → ติ๊ก Hz50 อย่างเดียว / เลือก 60 → ติ๊ก Hz60 อย่างเดียว และโหลดกลับได้ค่าเดิม', () => {
    for (const [v, h50, h60] of [['50', true, false], ['60', false, true]]) {
      const { body } = M.toRecord({ N2: 'x', F21: v });
      assert.deepEqual([body.Hz50, body.Hz60], [h50, h60]);
      assert.equal(M.fromRecord(body).F21, v);
    }
  });
});

describe('วันที่แบบไทย (ช่อง "ต้องการข้อมูลภายในวันที่")', () => {
  const ok = (s, v) => assert.equal(M.parseDate(s).value, v, s);
  const bad = (s) => assert.ok(M.parseDate(s).error, s);
  it("พ.ศ. 2 หลักตามตัวอย่างใน Excel: 15/10/68 และ '15/10/68 → 2025-10-15", () => {
    ok('15/10/68', '2025-10-15');
    ok("'15/10/68", '2025-10-15');
  });
  it('พ.ศ. 4 หลัก / ค.ศ. 4 หลัก / ISO', () => {
    ok('15/10/2568', '2025-10-15');
    ok('15/10/2025', '2025-10-15');
    ok('2025-10-15', '2025-10-15');
    ok('1/2/69', '2026-02-01');
  });
  it('29 ก.พ.: ปี 2567 (2024) มี / ปี 2568 (2025) ไม่มี', () => {
    ok('29/02/67', '2024-02-29');
    bad('29/02/68');
  });
  it('วันที่ไม่มีจริงหรือรูปแบบผิด → error', () => {
    for (const s of ['31/04/68', '00/01/68', '15/13/68', '15-10-68', 'พรุ่งนี้']) bad(s);
  });
  it('ว่าง / ข้อความตัวอย่าง → null', () => {
    assert.equal(M.parseDate('').value, null);
    assert.equal(M.parseDate('ป้อนข้อมูล').value, null);
  });
  it('แสดงกลับเป็น วว/ดด/ปป พ.ศ.', () => {
    assert.equal(M.formatDate('2025-10-15 00:00:00'), '15/10/68');
    assert.equal(M.formatDate(null), '');
  });
});
