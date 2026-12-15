// ชื่อที่คนอ่านเข้าใจของแต่ละช่อง/คอลัมน์ — อ่านจากป้ายในฟอร์มที่แสดงอยู่ (ฟอร์มเปิดค้างไว้เสมอ แค่ซ่อน)
import { M } from './mapping';

const specSelectOptions = (spec, link) => (spec.controls.find((c) => c.kind === 'select' && c.link === link) || {}).options;

const $ = (s, el = document) => el.querySelector(s);
const text = (el) => (el ? el.textContent.trim() : '');

function labelOf(el) {
  if (!el) return '';
  const fld = el.closest('.fld');
  if (fld) return text($('.lbl', fld));
  const xt = el.closest('.xt-v, .gt-v');
  if (xt) {
    const kids = [...xt.parentElement.children];
    const idx = kids.filter((c) => c.matches('.xt-v')).indexOf(xt);
    const heads = kids.filter((c) => c.matches('.xt-h'));
    if (heads[idx]) return text(heads[idx]);
  }
  const grp = el.closest('.group');
  if (grp) return text($('.group-title', grp));
  const sec = el.closest('.sec');
  return sec ? text($('h2', sec)) : '';
}

/** ชื่อของช่องกรอก (ใช้ในข้อความแจ้งข้อมูลผิด) */
export function labelForInput(id) {
  const el = $(`[data-in="${id}"],[data-extra="${id}"]`);
  if (!el) return id;
  const fld = el.closest('.fld'); if (fld) return text($('.lbl', fld));
  const grp = el.closest('.group'); if (grp) return text($('.group-title', grp));
  const inl = el.closest('.inline-lbl'); if (inl) return text(inl.firstChild);
  return id;
}

/** คอลัมน์ใน T-Data → ชื่อที่แสดงในหน้าตรวจสอบ */
export function columnLabels(spec) {
  const map = {};
  for (const f of M.FIELDS) {
    if (f.column) map[f.column] = labelOf($(`[data-in="${f.input}"]`)) || labelForInput(f.input) || f.input;
    else if (f.type === 'hz') { map.Hz50 = 'Hz = 50'; map.Hz60 = 'Hz = 60'; }
  }
  for (const c of M.CONTROLS) {
    if (c.bools) {
      for (const [n, col] of Object.entries(c.bools)) {
        const opts = specSelectOptions(spec, c.link);
        const radio = $(`[data-radio="${c.link}"][value="${n}"]`);
        const name = radio ? text(radio.nextElementSibling) : opts ? [...opts, ...(c.extraOptions || [])][n - 1] : n;
        map[col] = `${c.label}: ${name}`;
      }
    } else map[c.column] = c.label;
  }
  for (const c of [...M.TEXT_CHOICES, ...M.CHECK_BOOL, ...M.CHECK_TEXT]) map[c.column] = c.label;
  map[M.WITNESS.column] = '9. การเข้าดูการทดสอบ';
  for (const [n, col] of Object.entries(M.PAINT.stdBools)) map[col] = `สีมาตรฐาน: ${M.PAINT.STD_OPTIONS[n - 1].replace(/\s+/g, ' ')}`;
  map[M.PAINT.special] = 'สีพิเศษ'; map[M.PAINT.specialText] = 'สีพิเศษ (ชนิด / เฉด / ความหนา)'; map[M.PAINT.stdText] = 'สี: อื่นๆ / สีมาตรฐานอื่น';
  for (const s of M.SHARED) map[s.column] = s.label;
  for (const x of M.EXTRAS) map[x.column] = x.label;
  return map;
}
