// form-def.js — หน้าฟอร์ม "กรอก / แก้ไข" ของโปรแกรม PlanCost (ตามดีไซน์)
//
// ทุกช่องผูกกับเซลล์บนชีต "หน้าแรก" ของ PlanCost2020UI-Rev10.xlsm แบบเดียวกับฟอร์มเดิม
//   data-in="E8"                 ช่องกรอก → inputs.E8
//   data-sel="Setup!J24"         dropdown → controls['Setup!J24'] = เลขตัวเลือก (1..n)
//   data-radio="Setup!F46" value ปุ่มเลือก → controls['Setup!F46'] = value
//   data-check="Setup!F17"       ช่องติ๊ก → controls['Setup!F17'] = true/false
//   data-extra="xADATE"          ช่องที่มีเฉพาะในโปรแกรม (ไม่ขึ้นใน PDF) → extras.xADATE
// ตัวเลือกของ dropdown ดึงจาก spec (สร้างจากไฟล์ Excel) ตอนแสดงผล จึงตรงกับ Excel เสมอ
// ส่วนการจับคู่กับคอลัมน์ใน Access อยู่ที่ ../plancost.mapping.js ที่เดียว

(function (root) {
  const E = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DATE_HINT = 'ปี พ.ศ. 2 หลัก เช่น 15/10/68';
  const DATE_PH = 'วว/ดด/ปป';

  // ---------- ชิ้นส่วน ----------
  const input = (cell, { ph = 'ระบุ', w, cls = '' } = {}) =>
    `<input class="in ${cls}" data-in="${cell}" placeholder="${E(ph)}"${w ? ` style="width:${w}px;flex:0 0 ${w}px"` : ''} autocomplete="off">`;
  const T = (label, cell, o = {}) =>
    `<label class="fld" style="grid-column:span ${o.span || 1}"><span class="lbl">${E(label)}</span>` +
    (o.suffix ? `<span class="with-suffix">${input(cell, { ph: o.ph, w: o.w })}<span class="suffix">${E(o.suffix)}</span></span>` : input(cell, { ph: o.ph, w: o.w })) +
    (o.hint ? `<span class="hint" ${o.hintMode ? `data-mode="${o.hintMode}"` : ''}>${E(o.hint)}</span>` : '') + '</label>';
  const sel = (link, w) => `<select class="in" data-sel="${link}"${w ? ` style="width:${w}px;flex:0 0 ${w}px"` : ''}></select>`;
  const S = (label, link, o = {}) =>
    `<label class="fld" style="grid-column:span ${o.span || 1}"><span class="lbl">${E(label)}</span>${sel(link)}</label>`;
  const R = (link, value, text, extra = '') =>
    `<span class="opt"><label><input type="radio" data-radio="${link}" name="r-${link}" value="${value}"><span>${E(text)}</span></label>${extra}</span>`;
  const C = (link, text, extra = '') =>
    `<span class="opt"><label><input type="checkbox" data-check="${link}"><span>${E(text)}</span></label>${extra}</span>`;
  const grid = (n, ...items) => `<div class="grid" style="grid-template-columns:repeat(${n},minmax(0,1fr))">${items.join('')}</div>`;
  const col = (...items) => `<div class="col">${items.join('')}</div>`;
  const colA = (...items) => `<div class="col al">${items.join('')}</div>`; // ช่องกรอกข้างตัวเลือกตรงแนวกัน
  const hrow = (...items) => `<div class="hrow">${items.join('')}</div>`;
  const sub = (...items) => `<div class="sub">${items.join('')}</div>`;
  const small = (t) => `<span class="small">${E(t)}</span>`;
  const group = (title, ...content) => `<div class="group"><div class="group-title">${E(title)}</div>${content.join('')}</div>`;
  const note = (t, tone = 'info', mode) => `<p class="note ${tone}"${mode ? ` data-mode="${mode}"` : ''}>${E(t)}</p>`;
  const section = (id, num, title, sub_, body, o = {}) =>
    `<section class="sec" id="${id}"${o.mode ? ` data-mode="${o.mode}"` : ''}><header class="sec-head"><span class="sec-num">${E(num)}</span><h2>${E(title)}</h2><span class="sec-sub">${E(sub_)}</span></header>${body}</section>`;

  // ตารางแบบ Excel: หัวข้อ 1 แถว + ค่า 1 แถว
  const xtable = (cols) =>
    `<div class="xt" style="grid-template-columns:${cols.map((c) => `minmax(0,${c[1]}fr)`).join(' ')}">` +
    cols.map((c) => `<div class="xt-h">${E(c[0])}</div>`).join('') +
    cols.map((c) => `<div class="xt-v">${c[2]}</div>`).join('') + '</div>';

  // ---------- หมวดต่าง ๆ ----------
  const SECTIONS = [
    { id: 'sec-0', nav: '0 · SELLER', html: () => section('sec-0', '0', 'SELLER', 'ข้อมูลผู้ขอ', grid(4,
      T('ชื่อผู้ขอ', 'E8', { span: 2 }),
      T('ผู้เปิดประมูล / ลูกค้า', 'K8', { span: 2 }),
      T('ชื่อผู้ใช้ (Owner)', 'F10', { span: 2 }),
      T('โครงการ / Bid No.', 'K10', { span: 2 }),
      `<label class="fld" style="grid-column:span 2"><span class="lbl">ต้องการข้อมูลต้นทุน และแจ้งผล ภายในวันที่</span>${input('K11', { ph: DATE_PH })}<span class="hint">${DATE_HINT}</span><span class="hint" data-mode="production">สำหรับสอบถามต้นทุน (ไม่กรอกก็ได้)</span></label>`,
    )) },

    { id: 'sec-1', nav: '1 · REFERENCE', html: () => section('sec-1', 1, 'REFERENCE', 'อ้างอิง', grid(2,
      col(C('Setup!F17', 'ลูกค้าเคยใช้หม้อแปลงเอกรัฐ S/O', input('H13', { ph: 'เลขที่ S/O', w: 150 })),
        C('Setup!F18', 'ลูกค้า (ผู้ใช้) ไม่เคยสั่งหม้อแปลงเอกรัฐ'),
        C('Setup!F19', 'ออกแบบปกติตามมาตรฐานเอกรัฐ')),
      col(C('Setup!F20', 'อ้างอิงต้นทุนเลขที่', input('M13', { ph: 'เลขที่ต้นทุน', w: 150 })),
        C('Setup!F21', 'ออกแบบใหม่เพื่อทดแทนของเดิม'),
        C('Setup!F22', 'ออกแบบตามลูกค้ากำหนด (FIX DIMENSION)')),
    ) + grid(1, T('อื่นๆ', 'E18'))) },

    { id: 'sec-2', nav: '2 · TECHNICAL DATA', html: () => section('sec-2', 2, 'TECHNICAL DATA', 'ข้อมูลทางเทคนิค',
      xtable([
        ['KVA', 0.8, input('D21')], ['Phase', 0.6, input('E21')], ['Hz', 0.8, sel('Setup!HZ')],
        ['% TAPPING', 1.1, input('G21')], ['Tap', 1.5, sel('Setup!J24') + sel('Setup!J27')],
        ['PRIMARY VOLTAGE (V.)', 1.2, input('K21')], ['SECONDARY VOLTAGE (V.)', 1.2, input('N21')],
      ]) +
      xtable([
        ['TYPE OF TRANSFORMER', 1.4, sel('Setup!E34')], ['หมายเหตุ', 1, input('G24', { ph: 'เลือก “-” ต้องระบุ' })],
        ['LOADING TYPE', 1.4, sel('Setup!R34')], ['หมายเหตุ', 1, input('N24')],
      ]) +
      grid(6, T('VECTOR GROUP', 'E25', { span: 2 }), S('ชนิดตัวนำ', 'Setup!K34', { span: 2 }), T('หมายเหตุ', 'K25', { span: 2 }))) },

    { id: 'sec-3', nav: '3 · GUARANTEED', html: () => section('sec-3', 3, 'GUARANTEED', 'ค่ารับประกัน',
      group('มาตรฐาน Loss', col(
        R('Setup!F46', 1, 'มาตรฐานเอกรัฐ (IEC STANDARD ; TOTAL LOSS +10%)'),
        R('Setup!F46', 3, 'มาตรฐานเอกรัฐ (TIS STANDARD ; TOTAL LOSS +10%)'),
        R('Setup!F46', 2, 'พิเศษ', sel('Setup!N128', 90)),
        sub(hrow(small('อื่นๆ'), input('F30', { w: 260 })))))
      + `<div class="gt">
          <div class="gt-h" style="grid-column:1;grid-row:1">CORE LOSS (WATT.)</div>
          <div class="gt-h" style="grid-column:2;grid-row:1">COPPER LOSS (WATT.)</div>
          <div class="gt-h" style="grid-column:3/span 2;grid-row:1">% Z</div>
          <div class="gt-h" style="grid-column:5;grid-row:1">AT (°C)</div>
          <div class="gt-h" style="grid-column:6/span 2;grid-row:1">TEMP RISE OIL/WIND. (KELVIN)</div>
          <div class="gt-v" style="grid-column:1;grid-row:2">${input('D33')}</div>
          <div class="gt-v" style="grid-column:2;grid-row:2">${input('F33')}</div>
          <div class="gt-v" style="grid-column:3/span 2;grid-row:2">${input('J33')}</div>
          <div class="gt-v" style="grid-column:5;grid-row:2">${input('M33')}</div>
          <div class="gt-v" style="grid-column:6;grid-row:2">${input('N33', { ph: 'OIL' })}</div>
          <div class="gt-v" style="grid-column:7;grid-row:2">${input('O33', { ph: 'WIND.' })}</div>
          <div class="gt-b" style="grid-column:1/span 2;grid-row:3"><span class="gt-lbl">TOLERANCE ของ LOSS</span>${col(R('Setup!E53', 1, 'ตาม IEC STANDARD'), R('Setup!E53', 2, '+ 0%'), R('Setup!E53', 3, 'อื่นๆ', input('F37', { w: 140 })))}</div>
          <div class="gt-b" style="grid-column:3/span 2;grid-row:3"><span class="gt-lbl">TOLERANCE ของ % Z</span>${col(R('Setup!I53', 1, 'ตาม IEC STANDARD'), R('Setup!I53', 2, 'อื่นๆ', input('K37', { w: 110 })))}</div>
          <div class="gt-b gt-imp" style="grid-column:5/span 3;grid-row:3">
            <div class="gt-imp-h">IMPULSE : FULL WAVE (kV)</div>
            <div class="gt-imp-row"><span>HV / LV</span>${input('N37', { ph: 'HV' })}${input('O37', { ph: 'LV' })}</div>
          </div>
        </div>`) },

    { id: 'sec-4', nav: '4 · ACCESSORIES', html: () => section('sec-4', 4, 'ACCESSORIES', 'อุปกรณ์ประกอบ',
      col(C('Setup!F62', 'มาตรฐานเอกรัฐ'), C('Setup!F63', 'รายละเอียด เพิ่มเติม'))
      + `<div class="acc"><div class="acc-list">
          <div class="acc-row acc-head"><span></span><span>อุปกรณ์</span><span>WO/C · W/C</span><span>ยี่ห้อ / หมายเหตุ</span></div>
          ${[0, 1, 2, 3, 4, 5].map((i) => `<div class="acc-row"><span class="small">${i + 1}.</span>${sel(`Setup!F${75 + i}`)}${sel(`Setup!I${75 + i}`)}${input(`I${45 + 2 * i}`, { ph: 'ยี่ห้อ / หมายเหตุ' })}</div>`).join('')}
        </div><div class="acc-side">
          ${group('CABLE BOX TYPE', hrow(sel('Setup!K84', 90), input('N46', { ph: 'พิเศษ ระบุ', w: 160 })))}
          ${group('ชนิดหางปลา', hrow(sel('Setup!F96', 110), sel('Setup!J96', 130)))}
          ${group('ONLOAD TAPCHANGER', hrow(sel('Setup!F103', 140), sel('Setup!J103', 90)))}
          ${T('อื่นๆ (Comment)', 'M54')}
        </div></div>`
      + grid(1, T('อื่นๆ เพิ่มเติม (อุปกรณ์ประกอบ)', 'E57'))) },

    { id: 'sec-5', nav: '5 · OTHER', html: () => section('sec-5', 5, 'OTHER', 'น้ำมัน สี และสภาพแวดล้อม',
      grid(3, S('OIL TYPE · น้ำมันหม้อแปลงมาตรฐาน', 'Setup!R110', { span: 2 }), T('อื่นๆ', 'K62'))
      + group('สี',
        col(R('Setup!J109', 1, 'มาตรฐานเอกรัฐ', sel('Setup!K109', 240)), R('Setup!J109', 2, 'พิเศษ (ระบุด้านล่าง)')),
        `<div class="special">` + grid(3,
          group('ชนิดสี', sel('Setup!J116'), input('E68', { ph: 'หรือระบุ' })),
          group('เฉดสี', sel('Setup!L116'), input('J68', { ph: 'หรือระบุ' })),
          group('ความหนา (ไมครอน)', sel('Setup!N116'), input('N68', { ph: 'หรือระบุ' }))),
        grid(1, T('อื่นๆ', 'E70')) + `</div>`)
      + group('รายละเอียดสภาพแวดล้อม', col(
        R('Setup!E117', 1, 'มีไอเกลือจากทะเล'), R('Setup!E117', 2, 'มีฝุ่นมากในการติดตั้งใช้งาน'),
        R('Setup!E117', 3, 'มีไอสารเคมี'), R('Setup!E117', 4, 'มีการเคลื่อนย้ายบ่อยครั้ง'),
        R('Setup!E117', 5, 'อื่นๆ', input('O72', { w: 200 }))))) },

    { id: 'sec-6', nav: '6 · TEST', html: () => section('sec-6', 6, 'TEST', 'การทดสอบ',
      '<div class="cols2"><div class="col2">'
      + group('1. ROUTINE TEST', col(R('Setup!E124', 4, 'มอก.384'), R('Setup!E124', 1, 'IEC STANDARD'),
        R('Setup!E124', 2, 'ANSI / IEEE STANDARD'), R('Setup!E124', 3, 'อื่นๆ', input('N75', { w: 200 }))))
      + group('2. TYPE TEST', col(
        C('Setup!I124', 'IMPULSE : FULL WAVE (HV / LV)'),
        sub(hrow(input('K77', { ph: 'HV', w: 90 }), '<span>/</span>', input('M77', { ph: 'LV', w: 90 }), '<span class="suffix">kV</span>'), small('(HV SIDE < 20 MVA และ < 22 kV)'), small('(LV SIDE < 630 kVA และ 400 V., 8 MVA และ 6.6 kV., 20 MVA และ 11 kV)')),
        C('Setup!I125', 'CHOPPED WAVE (HV / LV)'),
        sub(hrow(input('K79', { ph: 'HV', w: 90 }), '<span>/</span>', input('M79', { ph: 'LV', w: 90 }), '<span class="suffix">kV</span>'), small('(HV SIDE และ LV SIDE < 630 kVA และ 400 V., 22 kV ถึง 36 kV ได้ทุกขนาด kVA)')),
        C('Setup!F155', 'TEMP RISE (2 วัน)'), sub(small('สามารถทดสอบได้ ขนาด ≤ 5000 kVA'))))
      + group('3. OIL TEST', col(C('Setup!E129', 'DGA'), C('Setup!E130', 'BREAK DOWN VOLTAGE'), C('Setup!E131', 'WATER CONTENT'), C('Setup!E132', 'POWER FACTOR')))
      + group('4. PARTIAL DISCHARGE', col(C('Setup!F137', 'ทดสอบ', sel('Table01!B41', 110)),
        sub(small('ทดสอบ ≤ 2500 kVA {OilType HV ≤ 33 kV, LV ≤ 416/240 V.}'), small('{DryType : Routine เมื่อ HV หรือ LV > 3.6 kV}'))))
      + group('5. POWER FACTOR', col(C('Setup!E134', 'ทดสอบ'), sub(small('(Test หม้อแปลง ความเป็นฉนวน)'))))
      + '</div><div class="col2">'
      + group('6. SOUND LEVEL TEST (1 วัน)', col(C('Setup!F141', 'ทดสอบ'), sub(small('(kVA < 3000 kVA)'))))
      + group('7. การทดสอบ VIBRATION (1 วัน)', col(C('Setup!F149', 'ทดสอบ')))
      + group('8. POLARIZATION INDEX TEST', col(C('Setup!F153', 'ทดสอบ')))
      + group('9. การเข้าดูการทดสอบ', col(R('Setup!U122', 1, 'ไม่มี'), R('Setup!U122', 2, 'มี'),
        sub(small('ถ้ามี'), R('Setup!Z122', 1, 'เข้าโรงงาน'), R('Setup!Z122', 2, 'Video conference'))))
      + group('10. Uncertainty', col(R('Setup!H157', 1, 'Yes'), R('Setup!H157', 2, 'No')))
      + group('11. LEAK TEST', col(R('Setup!S129', 1, 'EKARAT STANDARD'), R('Setup!S129', 2, 'CUSTOMER SPECIFY', input('J91', { w: 90 }) + '<span class="suffix">kPa</span>')))
      + group('12. ทดสอบ Pressure ถังเปล่า (หม้อแปลง N2)', hrow(input('O91', { w: 120 }), '<span class="suffix">kPa</span>'))
      + '</div></div>'
      + group('13. อื่นๆ', input('E92'), input('E93'))) },

    { id: 'sec-7', nav: '7 · PACKING', html: () => section('sec-7', 7, 'PACKING', 'บรรจุภัณฑ์',
      group('ลักษณะบรรจุภัณฑ์', col(R('Setup!F161', 1, 'มี'), R('Setup!F161', 2, 'ไม่มี')))
      + group('1. ชนิด', col(R('Setup!E164', 1, 'ลังไม้'), R('Setup!E164', 2, 'ลังเหล็ก'), R('Setup!E164', 3, 'พาเลท')))
      + group('2. การจัดส่ง', col(R('Setup!E170', 1, 'COMPLETE SET'), R('Setup!E170', 2, 'แยกชิ้นส่วนประกอบ')),
        grid(1, T('รายละเอียด (บรรทัด 1)', 'E102'), T('รายละเอียด (บรรทัด 2)', 'E104')))) },

    { id: 'sec-8', nav: '8 · TRANSPORT', html: () => section('sec-8', 8, 'TRANSPORT', 'การขนส่ง',
      group('1. ปลายทาง', colA(R('Setup!E180', 1, 'ในประเทศ', input('F108', { w: 220 })), R('Setup!E180', 2, 'ต่างประเทศ', input('M108', { w: 220 }))))
      + group('2. ขนส่งทาง', colA(R('Setup!E186', 1, 'ทางรถยนต์', sel('Setup!K178', 150)), R('Setup!E186', 2, 'ทางเรือ')))
      + group('3. Transportation test', col(C('Setup!E191', 'ทดสอบ'), C('Setup!G191', 'REPORT')))
      + group('4. SHOCK RECORDER', col(R('Setup!E194', 1, 'ONE WAY'), R('Setup!E194', 2, 'RETURN')))) },

    { id: 'sec-9', nav: '9 · ETC.', html: () => section('sec-9', 9, 'ETC.', 'ข้อมูลอื่นๆ',
      group('1. วัสดุของลูกค้าส่งให้ประกอบ / ผลิต', col(R('Setup!E201', 1, 'ไม่มี'), R('Setup!E201', 2, 'มี', input('K121', { w: 280 }))))
      + grid(3, T('2. จำนวนที่ต้องการ', 'F123', { suffix: 'เครื่อง', w: 120 }))
      + grid(3,
        T('กำหนดส่งประมาณวันที่', 'L123', { ph: DATE_PH, hint: DATE_HINT }),
        T('กำหนดการ ประมาณวันที่เปิด S/O', 'L124', { ph: DATE_PH, hint: DATE_HINT }),
        `<label class="fld"><span class="lbl">หรือภายใน</span><span class="with-suffix">${input('K125', { w: 80 })}<span class="suffix">วัน</span></span><span class="hint">นับจากได้รับ S/O รวมวันหยุด</span><span class="hint" data-mode="cost">กรณีสอบถามต้นทุน ไม่ต้องกรอก</span></label>`)
      + grid(4, T('3. ลูกค้าต้องการ SPARE PARTS', 'H127', { span: 4 }),
        T('4. ได้ขอแบบเสนอลูกค้ามาด้วยเลขที่', 'H129', { span: 3, ph: 'เลขที่แบบ' }),
        T('5. มีเอกสารแนบ', 'N129', { suffix: 'แผ่น' }),
        T('6. ข้อมูลอื่นๆ', 'E131', { span: 4 }))) },

    { id: 'sec-10', nav: '10 · การฝึกอบรม', html: () => section('sec-10', 10, 'การฝึกอบรม', 'กรณีผู้ขาย “ต้องการ” ฝ่ายวางแผนจะสำเนาข้อมูลถึงฝ่ายทรัพยากรมนุษย์',
      group('10.1', col(R('Setup!E234', 1, 'ไม่ต้องการ'), R('Setup!E234', 2, 'ต้องการ')))
      + group('10.2 กรณี “ต้องการ” ให้ระบุ', grid(1,
        T('10.2.1 หน่วยงาน / ศูนย์บริการ / อื่นๆ ที่ควรได้รับการอบรม', 'K136'),
        T('10.2.2 หัวข้อที่ต้องการอบรม', 'I137')))) },

    { id: 'sec-11', nav: '11 · APPROVE', mode: 'production', html: () =>
      section('sec-11', 11, 'APPROVE', 'สำหรับสอบถามการผลิตหม้อแปลงเท่านั้น',
        note('กรุณาเลือกหัวข้อ 1 หรือข้อ 2 เท่านั้น', 'warn')
        + col(C('Setup!E218', '1. ลูกค้าไม่ต้องการ APPROVE แบบก่อนผลิต'),
          C('Setup!E219', '2. ลูกค้าต้องการ APPROVE'),
          sub(hrow('<span>ในวันที่</span>', input('H145', { ph: DATE_PH, w: 110 }),
            '<span>และจะแจ้งให้ฝ่ายวิศวกรรมภายใน</span>', input('M145', { ph: '', w: 60 }), '<span>วัน หลังจากได้รับแบบ</span>')))
        + `<div class="approve"><table><thead><tr><th></th><th>รายการที่วิศวกรรมจะส่งให้ลูกค้า</th><th>รายการที่ลูกค้าเปลี่ยนแปลงได้</th><th>ระยะเวลาที่ผู้ขายจะได้รับแบบ App</th><th>ลูกค้าต้องส่ง Comment กลับ</th></tr></thead><tbody>
            <tr><td>${R('Setup!E228', 1, '2.1')}</td><td>ระยะ BOX และ BUSDUCT<br>ส่วนหม้อแปลงผลิตได้</td><td>–</td><td>–</td><td>–</td></tr>
            <tr><td>${R('Setup!E228', 2, '2.2')}</td><td>DIMENSION หม้อแปลง ±10%<br>ฐานหม้อแปลง 100%<br>วงจรคอนโทรล</td><td>รูปร่างของหม้อแปลง, วงจรคอนโทรล และอุปกรณ์ป้องกัน</td><td>Design Input เรียบร้อย</td><td>7 – 15 วัน</td></tr>
            <tr><td>${R('Setup!E228', 3, '2.3')}</td><td>แบบ 100% ของหม้อแปลง<br><span class="small">(จะได้รับแบบหลังจากออกแบบเสร็จ 100%)</span></td><td>–</td><td>หลังจากออกแบบเสร็จเรียบร้อยทุกขั้นตอน</td><td>3 วัน</td></tr>
          </tbody></table></div>`
        + col(R('Setup!E220', 1, '3. ไม่เคยส่งแบบ PRELIMINARY ให้ลูกค้า'),
          R('Setup!E220', 2, '4. เคยส่งแบบ PRELIMINARY เสนอลูกค้า และแนบมาด้วย เลขที่', input('K159', { w: 180 })))
        + group('5. อื่นๆ', input('E164'), input('E165')), { mode: 'production' })
      + section('sec-11-off', 11, 'APPROVE', 'สำหรับสอบถามการผลิตหม้อแปลงเท่านั้น',
        note('ใบสอบถามต้นทุนไม่ต้องป้อนข้อมูลข้อ 11 · เปลี่ยนเป็น “สอบถามการผลิตหม้อแปลง” ด้านบนเพื่อกรอก'), { mode: 'cost' }) },
  ];

  // Hz เป็น dropdown 50 / 60 ที่ผูกกับช่อง F21 (ไม่ใช่ตัวเลือกใน Excel) — ดู app.js
  const HZ = { link: 'Setup!HZ', input: 'F21', options: ['50', '60'] };

  root.PlanCostForm = { SECTIONS, HZ, DATE_HINT };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PlanCostForm;
})(typeof window !== 'undefined' ? window : globalThis);
