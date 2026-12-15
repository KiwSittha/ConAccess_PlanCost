// test/unit/app-form.test.js — หน้าฟอร์มของโปรแกรม (frontend/src/form/sections.jsx + แถบด้านบนใน FormView.jsx)
// ผูกกับเซลล์/ตัวเลือกใน Excel ถูกต้อง — อ่านซอร์ส JSX ตรง ๆ (เซลล์เขียนเป็นข้อความ c="E8", l="Setup!F17", v={1})
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spec } = require('../../excel/engine');
const M = require('../../public/plancost.mapping');

const src = (f) => fs.readFileSync(path.join(__dirname, '../../frontend/src', f), 'utf8');
const sections = src('form/sections.jsx');
const formView = src('app/FormView.jsx');
const HZ_LINK = 'Setup!HZ'; // dropdown 50/60 ที่ทำในโปรแกรม (frontend/src/lib/mapping.js)

const all = (text, re) => [...text.matchAll(re)].map((m) => m.slice(1));
// ช่องกรอก: <In c="..."> และ <T ... c="...">
const inputIds = (text) => all(text, /<(?:In|T)\b[^>]*?\bc="([^"]+)"/g).map(([id]) => id);
const selLinks = all(sections, /<(?:Sel|S)\b[^>]*?\bl="([^"]+)"/g).map(([l]) => l);
const radios = all(sections, /<Radio\b[^>]*?\bl="([^"]+)"[^>]*?\bv=\{(\d+)\}/g);
const checks = all(sections, /<Check\b[^>]*?\bl="([^"]+)"/g).map(([l]) => l);
const formIns = inputIds(sections);
const barIns = inputIds(formView);
const inputs = new Map(spec.inputs.map((i) => [i.id, i]));
const controls = spec.controls;

describe('หน้าฟอร์มของโปรแกรม ↔ ไฟล์ Excel', () => {
  it('อ่านซอร์สฟอร์มได้ (มีช่องและตัวเลือกจำนวนมาก)', () => {
    assert.ok(formIns.length > 60, `ช่องกรอก ${formIns.length}`);
    assert.ok(radios.length > 40 && checks.length > 20 && selLinks.length > 20);
    assert.deepEqual([...new Set(barIns)].sort(), ['N2', 'O5']);
    // เขียนเซลล์แบบคำนวณ (c={x}) ไม่ได้ เพราะเทสต์นี้ตรวจไม่ได้
    assert.doesNotMatch(sections, /<(?:In|T|Sel|S|Radio|Check)\b[^>]*?\b(?:c|l)=\{/);
  });
  it('ทุกช่องกรอกมีอยู่ในชีตและไม่ได้ล็อก', () => {
    for (const id of [...formIns, ...barIns]) {
      assert.ok(inputs.has(id), `ไม่มีช่อง ${id}`);
      assert.ok(!inputs.get(id).locked, `${id} ล็อกอยู่`);
    }
  });
  it('ช่องกรอกที่ไม่ล็อกทุกช่องอยู่ในฟอร์ม (Hz เป็น dropdown)', () => {
    const used = new Set([...formIns, ...barIns]);
    for (const i of spec.inputs) if (!i.locked && i.id !== 'F21') assert.ok(used.has(i.id), `ฟอร์มไม่มีช่อง ${i.id} (${i.label})`);
  });
  it('dropdown ทุกตัวมีใน Excel (ยกเว้น Hz ที่ทำในโปรแกรม)', () => {
    for (const link of selLinks) {
      if (link === HZ_LINK) continue;
      assert.ok(controls.some((c) => c.kind === 'select' && c.link === link), link);
    }
  });
  it('ปุ่มเลือกทุกปุ่มมีเลขที่มีใน Excel หรือเป็นตัวเลือกที่เพิ่มในโปรแกรม', () => {
    const extra = new Set(M.CONTROLS.flatMap((c) => (c.extraRadios || []).map((x) => `${c.link}#${x.value}`)));
    for (const [link, v] of radios) {
      const ok = controls.some((c) => c.kind === 'radio' && c.link === link && c.value === Number(v)) || extra.has(`${link}#${v}`);
      assert.ok(ok, `${link} = ${v}`);
    }
  });
  it('ช่องติ๊กทุกช่องมีใน Excel', () => {
    for (const link of checks) assert.ok(controls.some((c) => c.kind === 'check' && c.link === link), link);
  });
  it('ตัวเลือกทุกตัวใน Excel อยู่ในฟอร์ม (ยกเว้นตัวเลือกรายงาน Setup!F3 ที่เป็นปุ่มสลับด้านบน)', () => {
    const used = new Set([...selLinks, ...radios.map(([l]) => l), ...checks]);
    for (const c of controls) if (c.link !== 'Setup!F3') assert.ok(used.has(c.link), `ฟอร์มไม่มี ${c.kind} ${c.link}`);
  });
  it('ทุกช่อง/ตัวเลือกที่บันทึกลง Access อยู่ในฟอร์ม', () => {
    const ins = new Set([...formIns, ...barIns, 'F21']);
    for (const f of M.FIELDS) assert.ok(ins.has(f.input), f.input);
    const links = new Set([...selLinks, ...radios.map(([l]) => l), ...checks]);
    for (const c of [...M.CONTROLS, ...M.TEXT_CHOICES, ...M.CHECK_BOOL, ...M.CHECK_TEXT]) assert.ok(links.has(c.link), c.link);
  });
});
